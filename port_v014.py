"""Prism hook locations for the verified T3 Code 0.1.14 Windows distribution."""

import json
from pathlib import Path
import re
import runpy
import subprocess
import sys

from build import BASE, ROOT, catalog, extract, replace_one, sha, write_archive
from host_contract import CHUNK_NAME

CHAT = "ThreadRouteView-DndkhCBu.js"
MARKDOWN = "ChatMarkdown-DFccdeDB.js"
PICKER = "ProviderModelPicker-D5PQscdk.js"
SHELL = "main-BrVAFskQ.js"
CONTRACT = "themeResolver-BZZPNnUD.js"
USAGE = "_chat.usage-BYQR0xZi.js"
USAGE_DIALOG = "UsageAccessDialog-COS1nskb.js"


def patch_codex_credits(runtime):
    helper = source("codex-credits.mjs").replace("export function", "function")
    runtime = replace_one(runtime, "function codexRateLimitsToLimits(input) {",
        helper + "\nfunction codexRateLimitsToLimits(input) {\n"
        "\tconst codexBucket = input.rateLimitsByLimitId?.codex;\n"
        "\tconst balance = codexCreditBalance(codexBucket?.credits === undefined ? input.snapshot?.credits : codexBucket.credits);")
    runtime = replace_one(runtime, "...resetCredits ? { resetCredits } : {}\n\t};\n}\nfunction codexRateLimitsToUpdate",
        "...balance !== null ? { codexCreditBalance: balance } : {},\n"
        "\t\t...resetCredits ? { resetCredits } : {}\n\t};\n}\nfunction codexRateLimitsToUpdate")
    runtime = replace_one(runtime, "return windows.length > 0 ? { windows } : void 0;\n}\nfunction codexRateLimitsFailureMessage",
        "const changed = (!snapshot.limitId || snapshot.limitId === 'codex') && snapshot.credits !== undefined && "
        "codexCreditBalance(snapshot.credits) !== codexCreditBalance(previous?.credits);\n"
        "\treturn changed ? { windows, codexCreditBalance: codexCreditBalance(snapshot.credits) } : windows.length ? { windows } : void 0;\n}\nfunction codexRateLimitsFailureMessage")
    runtime = replace_one(runtime, "...update.individualLimit !== void 0 ? { individualLimit: update.individualLimit } : {}",
        "...update.credits !== undefined ? { credits:update.credits } : {},\n\t\t"
        "...update.individualLimit !== void 0 ? { individualLimit: update.individualLimit } : {}")
    runtime = replace_one(runtime, "if (update.windows.length === 0 || previous?.unavailable?.reason",
        "const balance = update.codexCreditBalance === undefined ? previous?.codexCreditBalance : update.codexCreditBalance;\n"
        "\tconst balanceChanged = (balance ?? null) !== (previous?.codexCreditBalance ?? null);\n"
        "\tif ((update.windows.length === 0 && !balanceChanged) || previous?.unavailable?.reason")
    runtime = replace_one(runtime, "if (!changed && previous !== void 0) return previous;",
        "if (!changed && !balanceChanged && previous !== void 0) return previous;")
    return replace_one(runtime, "...previous?.resetCredits !== void 0 ? { resetCredits: previous.resetCredits } : {},",
        "...balance != null ? { codexCreditBalance:balance } : {},\n\t\t"
        "...previous?.resetCredits !== void 0 ? { resetCredits: previous.resetCredits } : {},")


def source(name):
    return (ROOT / name).read_text("utf-8")


def rename_identifiers(code, aliases):
    names = "|".join(map(re.escape, aliases))
    return re.sub(r"(?<![\w$])(?:" + names + r")(?![\w$])",
                  lambda match: aliases[match.group()], code)


def bundle(esbuild, entry, output, global_name=None):
    options = ["--format=esm"] if global_name is None else [
        "--format=iife", "--global-name=" + global_name,
        "--jsx-factory=Z.createElement", "--jsx-fragment=Z.Fragment",
    ]
    subprocess.run(
        ["node", str(esbuild), str(ROOT / entry), "--bundle", "--platform=browser",
         "--target=chrome125", "--loader:.css=text", "--minify", "--legal-comments=inline",
         *options, "--outfile=" + str(output)], check=True)
    return output.read_text("utf-8")


def bridge_text(module_name, home, details, quota_header, *, host=None):
    module_import = "./" + module_name
    native = source("native-bridge.js").replace("__PRISM_MODULE__", module_import)
    native = replace_one(native, "{environment, ids}", "{environment, ids, connected}")
    native = replace_one(native, '  const connected=V(Zp.statusAtom(environment))==="live";\n', "")
    native = replace_one(native, "V(Tw.sessionGenerationAtom(environment))", "V(t3Catalog.sessionGenerationAtom(environment))")
    native = replace_one(native, "environment:p.environment,active:p.active", "nativeQuotas:true,environment:p.environment,active:p.active")
    native = replace_one(native, "p.environment && !p.working", "p.environment && p.connected && !p.working")
    native = replace_one(native, "environment:p.environment,ids:", "environment:p.environment,connected:p.connected,ids:")
    native = rename_identifiers(native, host.NATIVE if host else {"V": "wt", "t3Catalog": "dE", "ls": "Sf", "Xs": "Cf", "Fp": "Q_"})

    home_bridge = rename_identifiers(source("home-token-bridge.js"), host.HOME if host else {
        "ls": "Sf", "V": "wt", "Fp": "Q_", "Bm": "pd"})
    home_bridge = replace_one(home_bridge,
        "quota:{environment,providers,sources,active,model}});",
        'quota:{environment,providers,sources,active,model},quotaLink:Z.createElement(' + (host.LINK if host else 'Fl') + ','
        '{to:"/usage",hash:"limits",className:"ag-cs-home-tab"},"模型配额")});')

    picker = rename_identifiers(source("picker-bridge.js"), host.EFFORT if host else {"qb": "bC", "Gn": "Ot", "Xz": "rH"})
    picker = picker.replace("__PRISM_MODULE__", module_import)
    bindings = host.SESSION if host else {
        "Zo": "t3PrismNavigate", "$b": "kb", "uw": "zb", "kn": "t3PrismProviderEntries", "pU": "iK",
        "Cp": "B_", "Ur": "A", "nm": "t3PrismParams", "gs": "t3PrismQuietThread",
        "Rt": "t3PrismRunless", "mm": "Wc", "Vx": "t3PrismFolderIcon",
        "As": "t3PrismSyncStatus", "xs": "Fu",
        "bs": "t3PrismRelated", "_u": "Ch", "av": "t3PrismProviders", "Os": "t3PrismProjects",
        "br": "t3PrismNormalizeAgents", "xt": "t3PrismAgentTitle",
        "Cf": "t3PrismFocusThread",
    }
    # Keep the compiled component's local identifiers in their own lexical scope.
    session = ("const T3PrismSessionUI = (function(" + ",".join(bindings) + "){\n"
               + details + "\nreturn T3PrismSessionUI;\n})(" + ",".join(bindings.values()) + ");")
    imports = host.IMPORTS if host else [
        'import {St as t3PrismAggregateUsage,Km as t3PrismNavigate,'
        'au as t3PrismQuietThread,_u as t3PrismRelated,iu as t3PrismProjects,xu as t3PrismSyncStatus} '
        'from "./issuePresentation-B5GmOMfm.js";',
        'import {br as t3PrismProviderEntries,rl as t3PrismRunless,ql as t3PrismNormalizeAgents,'
        'Ll as t3PrismAgentTitle} from "./button-Dbe1jNP_.js";',
        'import {F as t3PrismProviders} from "./useSettings-BnnnTP3X.js";',
        'import {t as t3PrismFolderIcon} from "./folder-open-DLB9RWog.js";',
    ]
    return "\n".join([*imports,
        'import {t3PrismResultLinks,t3PrismResultFile} from "./' + (host.MARKDOWN if host else MARKDOWN) + '";',
        'const t3PrismParams = ref => ({environmentId:ref.environmentId,threadId:ref.threadId});',
        'const t3PrismFocusThread = () => document.querySelector(\'[data-workspace-area="conversation"]\')?.focus();',
        native, home, home_bridge, picker,
        session, quota_header,
    ])


def patch_chat(raw, bridge):
    raw = replace_one(raw, "var aW=(0,Z.memo)", bridge + "\nvar aW=(0,Z.memo)")
    raw = replace_one(raw, "onContextMenu:j,children:M",
        "onContextMenu:j,children:density=>Z.createElement(T3PrismSessionUI.Gate,"
        "{host:e,project:u,density,renderNative:M,menuOpen:i!==null})")
    raw = replace_one(raw, "):Ky=t[778];let qy;", "):Ky=t[778];"
        'if(o==="draft"&&!p)Ky=Z.createElement(Z.Fragment,null,Z.createElement(T3PrismTokenGate,'
        "{environment:Gr.environmentId,providers:ps}),Ky);let qy;")
    raw = replace_one(raw, "(0,$.jsx)(rH,{control:e,traits:n,locked:s})",
                      "(0,$.jsx)(T3PrismEffortGate,{control:e,traits:n,locked:s})")
    raw = replace_one(raw, "function tH(e){let t=", 'function tH(e){'
        "if(e.target?.closest?.('[data-t3p-effort-slider]')&&"
        "['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;let t=")
    raw = replace_one(raw, "(0,$.jsx)(aW,{activeThreadEnvironmentId:Gr.environmentId",
        '(0,$.jsxs)(T3PrismScope,{environment:Gr.environmentId,connected:Jo?.connection.phase==="connected",'
        'draft:o==="draft",thread:Gr.id,working:qc,hasError:!!Ri,providers:ps,'
        'children:[(0,$.jsx)(aW,{activeThreadEnvironmentId:Gr.environmentId')
    return replace_one(raw,
        "...wg?{onFindInThread:Dg}:{}})]}),(0,$.jsx)(`div`,{className:`relative flex min-h-0 min-w-0 flex-1`",
        "...wg?{onFindInThread:Dg}:{}}),Z.createElement(T3PrismQuotaUI.Header,{providers:ps,environment:Gr.environmentId}),Z.createElement(T3PrismSlot)]})]}),"
        "(0,$.jsx)(`div`,{className:`relative flex min-h-0 min-w-0 flex-1`")


def patch_shell(raw):
    raw = replace_one(raw, "ae=cf(JH),oe=cf(qH)",
        "nativeFolders=cf(JH),prismFolders=Z.useSyncExternalStore(t3PrismFolderSubscription,t3PrismFolderTheme,()=>false),"
        "ae=nativeFolders||prismFolders,oe=cf(qH)")
    raw = replace_one(raw, "keepEmptyFolders:e=>_n.length>0||e.pinned&&!e.archived",
        "keepEmptyFolders:e=>_n.length>0||!e.archived&&(e.pinned||prismFolders&&!e.isScratch&&!e.representative?.isScratch)")
    raw = replace_one(raw, "else if(pr!==null&&i.marker===`active-placeholder`)for(let t of pr){",
        "else if(pr!==null&&i.marker===`active-placeholder`){"
        'if(pr.length&&prismFolders)n.push(Z.createElement("li",{key:"prism-projects"},'
        'Z.createElement("h2",{className:"t3p-projects-title"},/^zh/i.test(navigator.language)?"项目":"Projects")));'
        'for(let t of pr){')
    raw = replace_one(raw, "`project-folder-more:${t.group.projectKey}`))}else bb2509:",
                     "`project-folder-more:${t.group.projectKey}`))}}else bb2509:")
    return replace_one(raw, '"data-testid":a?`sidebar-row-folder`:`sidebar-row-slim`',
        '"data-t3p-project":a?void 0:e.projectDisplayName,"data-testid":a?`sidebar-row-folder`:`sidebar-row-slim`')


def patch_picker(raw):
    picker = replace_one(raw,
        "hideIndicator:f,selectedFill:p,index:m,value:h,disabled:g,className:v,children:[l,T,z]",
        '"data-t3p-model":e.slug,hideIndicator:f,selectedFill:p,index:m,value:h,disabled:g,className:v,children:[l,T,z]')
    picker = replace_one(picker, "value:{modelLabel:P},children:", "value:{modelLabel:P,prismModel:e.model},children:")
    return picker


def patch_usage(raw):
    return replace_one(raw, "(0,Z.useState)(ur)",
        '(0,Z.useState)(()=>{const prefs=ur();return location.hash==="#limits"?{...prefs,metric:"limits"}:prefs})')


def patch_dialog(raw, credit_ui):
    dialog = replace_one(raw, "function Ft(e){",
                         credit_ui + "\nfunction Ft(e){")
    dialog = replace_one(dialog, "(0,Q.jsx)(yt,{presentations:f,now:i})",
        '(0,Q.jsxs)("div",{className:"flex flex-col gap-4",children:['
        '(0,Q.jsx)(T3PrismCreditUI.CreditDetails,{presentations:f}),(0,Q.jsx)(yt,{presentations:f,now:i})]})')
    return dialog


def patch_network(raw, contract):
    network = replace_one(raw, "modelFilter:y(x0)}),Wge=",
                          "modelFilter:y(x0),prismStudio:y(C)}),Wge=")
    network = replace_one(network, "accessRequests:y(qk(Wge))}),Gge=",
        "accessRequests:y(qk(Wge)),prismStudio:y(" + contract["schema"](True) + ")}),Gge=")
    return replace_one(network, "zeroSpendCap:y(C),credentialFingerprint:",
                                  "zeroSpendCap:y(C),codexCreditBalance:y(z),credentialFingerprint:")


def patch_backend(read, contract):
    changes = {}
    model = "apps/server/dist/model-DwEZ5ReU.mjs"
    server = "apps/server/dist/server-CV2AG1xJ.mjs"
    model_text = replace_one(read(model), "zeroSpendCap: optional(Boolean$1),",
                             "zeroSpendCap: optional(Boolean$1),\n\tcodexCreditBalance: optional(TrimmedNonEmptyString),")
    changes[model] = contract["patch_contract"](model_text, False, replace_one).encode()
    changes[server] = contract["patch_server"](read(server), replace_one).encode()
    layer = "apps/server/dist/runtimeLayer-CG43C1Kr.mjs"
    changes[layer] = patch_codex_credits(read(layer)).encode()
    return changes


MARKDOWN_ALIASES = {"Bf": "Nf", "Gg": "Cg", "__": "Qg", "Rg": "gg", "y_": "e_", "Al": "mr"}


def build_adapter(esbuild, archive, output, original_hash, host=None):
    profile = host or sys.modules[__name__]
    tree, offset = catalog(archive)
    asset = BASE + "assets/"
    paths = host.compatible_modules(archive, tree, offset) if host else {}
    if paths is None:
        raise ValueError("The installed T3 modules no longer match the verified adapter")
    def read(path):
        return extract(archive, tree, offset, paths.get(path, path)).decode("utf-8")
    changes = {}
    html_path = BASE + "index.html"
    html = read(html_path)
    match = re.search(r'<script type="importmap">(.*?)</script>', html, re.S)
    if match is None:
        html = replace_one(html, "<head>", '<head>\n    <script type="importmap">{"imports":{}}</script>')
        match = re.search(r'<script type="importmap">(.*?)</script>', html, re.S)
    mapping = json.loads(match[1])
    imports = mapping["imports"]

    def put(stem, extension, content):
        if isinstance(content, str):
            content = content.encode("utf-8")
        name = f"{stem}-{sha(content)[:14]}.{extension}"
        changes[asset + name] = content
        return name

    def overlay(original, content):
        original = Path(paths.get(asset + original, original)).name
        assert "/assets/" + original not in imports
        name = put(CHUNK_NAME.fullmatch(original)[1] + "-Prism", "js", content)
        imports["/assets/" + original] = "/assets/" + name
        return name

    runtime = bundle(esbuild, "runtime.mjs", output / "runtime.mjs")
    module = put("t3-prism", "js", "/*! T3 Prism. Includes Obsidian Prism v1.0.8 by RMvdesi. GPL-3.0-only. */\n" + runtime)
    home = bundle(esbuild, "home-token-view.jsx", output / "token-home.js", "T3PrismTokenUI")
    details = bundle(esbuild, "session-details.jsx", output / "session-ui.js", "T3PrismSessionUI")
    quota_header = bundle(esbuild, "native-quota-header.jsx", output / "quota-header.js", "T3PrismQuotaUI")
    bridge = bridge_text(module, home, details, quota_header, host=host)
    for original, actual in paths.items():
        if original != actual and original.startswith(asset):
            bridge = bridge.replace('"./' + Path(original).name + '"', '"./' + Path(actual).name + '"')
    chat = overlay(profile.CHAT, profile.patch_chat(read(asset + profile.CHAT), bridge))
    markdown = rename_identifiers(source("session-file-links.js"), profile.MARKDOWN_ALIASES)
    overlay(profile.MARKDOWN, read(asset + profile.MARKDOWN) + "\n" + markdown)
    overlay(profile.PICKER, profile.patch_picker(read(asset + profile.PICKER)))
    overlay(profile.SHELL, source("sidebar-bridge.js") + "\n" + profile.patch_shell(read(asset + profile.SHELL)))
    overlay(profile.USAGE, profile.patch_usage(read(asset + profile.USAGE)))
    credit_ui = bundle(esbuild, "credit-details.jsx", output / "credit-details.js", "T3PrismCreditUI")
    overlay(profile.USAGE_DIALOG, profile.patch_dialog(read(asset + profile.USAGE_DIALOG), credit_ui))
    contract = runpy.run_path(str(ROOT / "home-contract.py"))
    overlay(profile.CONTRACT, profile.patch_network(read(asset + profile.CONTRACT), contract))

    dock = source("conversation-dock.css")
    for mode in ("light", "dark"):
        image = put("prism-dock-" + mode, "webp", (ROOT / "vendor" / f"dock-{mode}.webp").read_bytes())
        dock = replace_one(dock, "__" + mode.upper() + "_FRAME__", image)
    # The new draft layout reserves half its height with a flex pseudo-element.
    # Home Studio occupies that space and needs the composer to remain reachable.
    studio_layout = ("[data-chat-composer-overlay]:has(>.t3p-token-seat)::before"
                     "{content:none}")
    style = put("prism-shell", "css", "\n".join([source("sidebar-appearance.css"), dock, source("session-details.css"), studio_layout]))
    html = html[:match.start(1)] + json.dumps(mapping, separators=(",", ":")) + html[match.end(1):]
    changes[html_path] = replace_one(html, "</head>", '<link rel="stylesheet" href="/assets/' + style + '">\n  </head>').encode()
    backend = {paths.get(path, path): data for path, data in profile.patch_backend(read, contract).items()}
    changes.update(backend)
    write_archive(archive, output, tree, offset, changes, {html_path, *backend}, original_hash, module, chat)
