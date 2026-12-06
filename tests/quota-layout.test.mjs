import test from "node:test";
import assert from "node:assert/strict";
import {parentQuotaBounds,quotaDensity} from "../quota-layout.mjs";

const rect = (left,right,top=0,bottom=52) => ({left,right,width:right-left,top,bottom});

test("the parent keeps its own titlebar controls and popover bounds when a child opens", () => {
  const main = rect(256,900), child = rect(900,1440);
  assert.deepEqual(parentQuotaBounds(main,1440,[child],[rect(860,888),rect(1335,1427)]),
    {left:256,right:900,toolbarEnd:860});
});

test("an overlay sheet bounds the popup even when the parent header stays full width", () => {
  const header = rect(210,850);
  assert.deepEqual(parentQuotaBounds(header,850,[rect(494,850)],[rect(800,840)]),
    {left:210,right:494,toolbarEnd:494});
  assert.deepEqual(parentQuotaBounds(header,850,[rect(0,850)],[]),{left:210,right:210,toolbarEnd:210});
});

test("the available parent space determines whether to show names, just rings, or the details button", () => {
  assert.deepEqual([580,360,280,150,30].map(space=>quotaDensity(space,3)),
    ["full","compact","rings","summary","hidden"]);
});
