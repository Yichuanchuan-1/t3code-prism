"""Add an explicitly requested read-only aggregate to the existing scoped usage RPC."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PROJECT = dict(id="text", title="text")
ACTIVITY = dict(project="text", day="text", sessions="count", messages="count")
USAGE = dict(project="text", day="text", provider="text", model="text",
             turns="count", reported="count", complete="count", input="count",
             output="count", cached="count", cacheInput="count")


def schema(browser, names=None):
    struct, array, string, number = names or (("w", "E", "x", "V") if browser else (
        "Struct", "ArraySchema", "String$1", "NonNegativeInt"))
    def rows(fields):
        members = ",".join(f"{key}:{string if kind == 'text' else number}" for key, kind in fields.items())
        return f"{array}({struct}({{{members}}}))"
    return f"{struct}({{day:{string},projects:{rows(PROJECT)},activity:{rows(ACTIVITY)},usage:{rows(USAGE)}}})"


def patch_contract(source, browser, replace):
    if browser:
        source = replace(source, "provisional:y(C),modelFilter:y(V2)}),U2=",
                         "provisional:y(C),modelFilter:y(V2),prismStudio:y(C)}),U2=")
        return replace(source, "pricing:z2,scanDurationMs:V,modelFilter:y(V2)}),W2=",
                       "pricing:z2,scanDurationMs:V,modelFilter:y(V2),prismStudio:y("+schema(True)+")}),W2=")
    source = replace(source, "const UsageSummaryInput = Struct({", "const UsageSummaryInput = Struct({\n\tprismStudio: optional(Boolean$1),")
    return replace(source, "const UsageSummary = Struct({", "const UsageSummary = Struct({\n\tprismStudio: optional("+schema(False)+"),")


def patch_server(source, replace):
    old = "[WS_METHODS.serverGetUsageSummary]: (input) => usage.readSummary(input),"
    query = (ROOT / "home-projects.sql").read_text("utf-8").strip()
    assert "`" not in query and "${" not in query
    # The native handler already checks diagnostics:read. Project metadata needs the additional scope.
    new = """[WS_METHODS.serverGetUsageSummary]: (input) => {
      if (!input.prismStudio) return usage.readSummary(input);
      const {prismStudio, ...nativeInput} = input;
      const ordinary = usage.readSummary(nativeInput);
      if (!currentSession.scopes.includes(AuthOrchestrationReadScope)) return ordinary;
      return ordinary.pipe(flatMap(summary => sql`QUERY`.pipe(
        map$2(rows => ({...summary, prismStudio: JSON.parse(rows[0].studio)})),
        catch_(() => succeed(summary)))));
    },"""
    return replace(source, old, new.replace("QUERY", query))
