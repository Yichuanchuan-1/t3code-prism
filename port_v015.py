"""T3 0.1.15 renderer bindings and server wire contracts for Windows."""
from build import BASE, replace_one
from port_v014 import source

CHAT = "ThreadRouteView-D9vnULoe.js"
MARKDOWN = "ChatMarkdown-DeMNfQ00.js"
PICKER = "ProviderModelPicker-B-WZxD6-.js"
SHELL = "main-BhaM5q58.js"
CONTRACT = "diffRendering-DymrpUg7.js"
USAGE = "_chat.usage-C6-RD2EI.js"
USAGE_DIALOG = "UsageAccessDialog-f_soc5Ox.js"
MODEL = "apps/server/dist/src-BEASriXP.mjs"
SERVER = "apps/server/dist/server-Ie9T7x7j.mjs"
LAYER = "apps/server/dist/runtimeLayer-C_f5DgFI.mjs"
NATIVE = {"ls":"S", "Xs":"Pr", "Fp":"Nt", "V":"ln", "t3Catalog":"sc"}
HOME = {"ls":"S", "V":"ln", "Fp":"Nt", "Bm":"au"}
LINK = "cm"
EFFORT = {"qb":"x3", "Gn":"bi", "Xz":"YE"}
MARKDOWN_ALIASES = {"Bf":"Zm", "Gg":"G1", "__":"b0", "Rg":"R1", "y_":"S0", "Al":"Br"}
SESSION = {
    "Zo":"Gp", "$b":"r2", "uw":"b2", "kn":"A", "pU":"dj", "Cp":"Qg", "Ur":"$n",
    "nm":"t3PrismParams", "gs":"Dl", "Rt":"ar", "mm":"uh", "Vx":"t3PrismFolderIcon",
    "As":"Tu", "xs":"ed", "bs":"Fl", "_u":"Lv", "av":"wo", "Os":"fl",
    "br":"k", "xt":"no", "Cf":"t3PrismFocusThread",
}
IMPORTS = [
    'import {do as t3PrismAggregateUsage} from "./collapsible-DDFZ63O2.js";',
    'import {t as t3PrismFolderIcon} from "./folder-open-mhU3Yuc7.js";',
]


def patch_chat(raw, bridge):
    raw = replace_one(raw, "var nk=(0,Z.memo)", bridge + "\nvar nk=(0,Z.memo)")
    raw = replace_one(raw, "onContextMenu:N,children:P",
        "onContextMenu:N,children:density=>Z.createElement(T3PrismSessionUI.Gate,"
        "{host:e,project:d,density,renderNative:P,menuOpen:a!==null})")
    raw = replace_one(raw, "):fv=n[765];let mv;", "):fv=n[765];"
        'if(l==="draft"&&!_)fv=Z.createElement(Z.Fragment,null,Z.createElement(T3PrismTokenGate,'
        "{environment:Zr.environmentId,providers:Is}),fv);let mv;")
    raw = replace_one(raw, "(0,$.jsx)(YE,{control:e,traits:r,locked:c})",
                      "(0,$.jsx)(T3PrismEffortGate,{control:e,traits:r,locked:c})")
    raw = replace_one(raw, "function qE(e){let t=", "function qE(e){"
        "if(e.target?.closest?.('[data-t3p-effort-slider]')&&"
        "['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;let t=")
    raw = replace_one(raw, "(0,$.jsx)(nk,{activeThreadEnvironmentId:Zr.environmentId",
        '(0,$.jsxs)(T3PrismScope,{environment:Zr.environmentId,connected:ms?.connection.phase==="connected",'
        'draft:l==="draft",thread:Zr.id,working:bl,hasError:!!Ui,providers:Is,'
        'children:[(0,$.jsx)(nk,{activeThreadEnvironmentId:Zr.environmentId')
    return replace_one(raw, "...Bg?{onFindInThread:Wg}:{}})]}),(0,$.jsx)(`div`,{className:`relative flex min-h-0 min-w-0 flex-1`",
        "...Bg?{onFindInThread:Wg}:{}}),Z.createElement(T3PrismQuotaUI.Header,{providers:Is,environment:Zr.environmentId}),"
        "Z.createElement(T3PrismSlot)]})]}),(0,$.jsx)(`div`,{className:`relative flex min-h-0 min-w-0 flex-1`")


def patch_shell(raw):
    raw = replace_one(raw, "ue=wd(PK),de=wd(NK)",
        "nativeFolders=wd(PK),prismFolders=Q.useSyncExternalStore(t3PrismFolderSubscription,t3PrismFolderTheme,()=>false),"
        "ue=nativeFolders||prismFolders,de=wd(NK)")
    raw = replace_one(raw, "keepEmptyFolders:e=>pn.length>0||e.pinned&&!e.archived",
        "keepEmptyFolders:e=>pn.length>0||!e.archived&&(e.pinned||prismFolders&&!e.isScratch&&!e.representative?.isScratch)")
    raw = replace_one(raw, "else if(Qn!==null&&i.marker===`active-placeholder`)for(let t of Qn){",
        "else if(Qn!==null&&i.marker===`active-placeholder`){"
        'if(Qn.length&&prismFolders)n.push(Q.createElement("li",{key:"prism-projects"},'
        'Q.createElement("h2",{className:"t3p-projects-title"},/^zh/i.test(navigator.language)?"项目":"Projects")));'
        'for(let t of Qn){')
    raw = replace_one(raw, "`project-folder-more:${t.group.projectKey}`))}else switch",
                           "`project-folder-more:${t.group.projectKey}`))}}else switch")
    return replace_one(raw, '"data-testid":a?`sidebar-row-folder`:`sidebar-row-slim`',
        '"data-t3p-project":a?void 0:e.projectDisplayName,"data-testid":a?`sidebar-row-folder`:`sidebar-row-slim`')


def patch_picker(raw):
    raw = replace_one(raw, "hideIndicator:d,selectedFill:f,index:p,value:m,disabled:h,",
                      '"data-t3p-model":e.slug,hideIndicator:d,selectedFill:f,index:p,value:m,disabled:h,')
    return replace_one(raw, "value:{modelLabel:N},children:", "value:{modelLabel:N,prismModel:e.model},children:")


def patch_usage(raw):
    return replace_one(raw, "(0,Q.useState)(hr)", '(0,Q.useState)(()=>{const prefs=hr();'
                       'return location.hash==="#limits"?{...prefs,metric:"limits"}:prefs})')


def patch_dialog(raw, credit_ui):
    # This chunk's React binding is Q. Keep the compiled JSX factory local.
    raw = replace_one(raw, "function Ft(e){", "const T3PrismCreditUI=(function(Z){\n" + credit_ui
                      + "\nreturn T3PrismCreditUI;})(Q);\nfunction Ft(e){")
    native = "(0,$.jsx)(yt,{presentations:d,now:i})"
    return replace_one(raw, native, '(0,$.jsxs)("div",{className:"flex flex-col gap-4",children:['
                       '(0,$.jsx)(T3PrismCreditUI.CreditDetails,{presentations:d}),' + native + ']})')


def patch_schema(raw, contract, browser):
    struct, array, string, number, optional, boolean, filter_type, access = (
        ("z","B","q","J","F","R","CT","tb(mze)") if browser else
        ("C","k","L","z","g","w","rw","ForwardCompatibleArray(aw)"))
    schema = contract["schema"](browser, (struct, array, string, number))
    def add(before, field, schema_type):
        return before + "," + field + ":" + optional + "(" + schema_type + ")"
    field = "modelFilter:" + optional + "(" + filter_type + ")"
    raw = replace_one(raw, field + ",ifRevision:", add(field, "prismStudio", boolean) + ",ifRevision:")
    field = "accessRequests:" + optional + "(" + access + ")"
    raw = replace_one(raw, field + ",revision:", add(field, "prismStudio", schema) + ",revision:")
    field = "zeroSpendCap:" + optional + "(" + boolean + ")"
    return replace_one(raw, field + ",credentialFingerprint:",
                       add(field, "codexCreditBalance", string) + ",credentialFingerprint:")


def patch_network(raw, contract):
    return patch_schema(raw, contract, True)


def patch_server(raw):
    query = source("home-projects.sql").strip()
    if "`" in query or "${" in query:
        raise ValueError("Unexpected SQL template syntax")
    handler = """[Q.serverGetUsageSummary]:input=>{
      if(!input.prismStudio)return _e.readSummary(input);
      const {prismStudio,ifRevision,...nativeInput}=input;
      const ordinary=_e.readSummary(nativeInput);
      if(!e.scopes.includes("orchestration:read"))return ordinary;
      return ordinary.pipe(H(summary=>o`QUERY`.pipe(
        P(rows=>({...summary,prismStudio:JSON.parse(rows[0].studio)})),R(()=>summary))));
    }"""
    return replace_one(raw, "[Q.serverGetUsageSummary]:e=>_e.readSummary(e)", handler.replace("QUERY", query))


def patch_codex_credits(raw):
    helper = source("codex-credits.mjs").replace("export function", "function")
    start = "function codexRateLimitsToLimits(e){"
    raw = replace_one(raw, start, helper + "\n" + start +
        "const bucket=e.rateLimitsByLimitId?.codex;"
        "const balance=codexCreditBalance(bucket?.credits===undefined?e.snapshot?.credits:bucket.credits);")
    raw = replace_one(raw, "...t?{resetCredits:t}:{}}}function codexRateLimitsToUpdate",
        "...balance!==null?{codexCreditBalance:balance}:{},...t?{resetCredits:t}:{}}}function codexRateLimitsToUpdate")
    raw = replace_one(raw, "return r.length>0?{windows:r}:void 0}function codexRateLimitsFailureMessage",
        "const balance=codexCreditBalance(e.credits);"
        "return (!e.limitId||e.limitId==='codex')&&e.credits!==undefined&&balance!==codexCreditBalance(t?.credits)"
        "?{windows:r,codexCreditBalance:balance}:r.length?{windows:r}:void 0}function codexRateLimitsFailureMessage")
    raw = replace_one(raw, "...t.individualLimit===void 0?{}:{individualLimit:t.individualLimit}",
        "...t.credits===undefined?{}:{credits:t.credits},...t.individualLimit===void 0?{}:{individualLimit:t.individualLimit}")
    raw = replace_one(raw, "if(n.windows.length===0||t?.unavailable?.reason",
        "const balance=n.codexCreditBalance===undefined?t?.codexCreditBalance:n.codexCreditBalance;"
        "const balanceChanged=(balance??null)!==(t?.codexCreditBalance??null);"
        "if((!n.windows.length&&!balanceChanged)||t?.unavailable?.reason")
    raw = replace_one(raw, "if(!i&&t!==void 0)return t;let a=t===void 0?{reason:`probeFailed`}",
        "if(!i&&!balanceChanged&&t!==void 0)return t;let a=t===void 0?{reason:`probeFailed`}")
    return replace_one(raw, "...t?.resetCredits===void 0?{}:{resetCredits:t.resetCredits}",
        "...balance!=null?{codexCreditBalance:balance}:{},...t?.resetCredits===void 0?{}:{resetCredits:t.resetCredits}")


def patch_backend(read, contract):
    return {
        MODEL: patch_schema(read(MODEL), contract, False).encode(),
        SERVER: patch_server(read(SERVER)).encode(),
        LAYER: patch_codex_credits(read(LAYER)).encode(),
    }


def compatible_modules(archive, tree, offset):
    from host_contract import match_modules
    assets = BASE + "assets/"
    contracts = {
        "apps/server/dist/runtimeLayer-DGkLxXU-.mjs": "85742726b7445f2f6121e849d4f505a5396b4b9d5d9f72f40f0c26d15c3b0094",
        BASE + "index.html": "0c250d2202b1429a5d43af665e4a548fb00feba531e35691c6c8f2996b7c2a87",
        assets + CHAT: "65c95563e40bdfc2fb5f67ad8c3bc89ad35325a23015b17c75d233462cd83c73",
        assets + MARKDOWN: "5a78956d518c90d9d5d0983116c6d3cfe270083aeed276fc699baee9ef1135d3",
        assets + PICKER: "49740459af587045bb7bb887196a76258419ac6d0cc4b022be3c10ea2a59801a",
        assets + SHELL: "cd831d2c61e386c0cdd051a04e1d5875cc3f440661f556cb0b1c87c97c89622e",
        assets + CONTRACT: "6e4f5a0a6ecd7e69b684293321d3862f78ff9d528d0355d44ddc26383f8426e3",
        assets + USAGE: "6c341380c5100e41919cb3318f89894166cf60bba45e73ad086c3a89bded2097",
        assets + USAGE_DIALOG: "ce1ed8d6d228d3860b0612c94aa5654cbf514df82112d642a311a69a51e3e6b6",
        assets + "collapsible-DDFZ63O2.js": "bf0f8781cdfab4157f22071a91ffe75ddb9e4b6510ecc800aa803a3cce6ee642",
        assets + "folder-open-mhU3Yuc7.js": "056644fb1a6fa7d284dc15634193ee99d15e3ff1ba337205a70bbce9aea7b7aa",
        assets + "sideChatPane-430cjoVo.js": "8fab26e89953043358dec0497f716f0c0becbed7b10236c851332ffd06f7337b",
        assets + "LinkMachineSelect-ClSFDFUX.js": "2334a4a8fb43d7d1b44a68f917bd4361b2086624a809d7fb5584eac6b00eac07",
        assets + "ReadOnlyThreadTimeline-CiBrpDmJ.js": "2df1b6504f0d8b7f67496f39cebdc71bb581fd9f1d9bf8a106a5276f7c5107c1",
        assets + "ThreadDetailsItemsMenu-ZYUPrVJ5.js": "424c674cce18114d49f8eae75efbf47638f52853f9a03451088d3f8526a1d6e0",
        assets + "LinkedThreadPane-BIIcufSQ.js": "48154aca934e3cc3e7b29039d302fcc89309bb9ae64124002cf1198b501a319b",
        assets + "index-Cs_UnV4T.js": "be21314a9883c948a2343ca7d02c0265d7c12d1792ec7e5557f6eb7b40c28d27",
        assets + "rolldown-runtime-9C0vUP4u.js": "c6c5a7b0a25b84c6240d2a472914ca095c28fde4662f70f87f7372e9ee5f15d0",
        MODEL: "21608009c3d3e379c45782903b5eefc5ea7f7cac50a9c28a3f7b80aba1c3e161",
        SERVER: "1b7ff6ae52acdc78ab82d7c412ac1f8db43564ab8a48314fc33ba801fd279fbc",
        LAYER: "634efba50d76db20f224ba379a581c88282a7e01f436f00c8da15bb55df739dd",
    }
    return match_modules(archive, tree, offset, contracts)
