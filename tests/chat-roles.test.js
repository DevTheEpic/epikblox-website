import test from "node:test";
import assert from "node:assert/strict";
import {roleFor} from "../epikblox-blank/public/chat-roles.js";

test("staff names map to their chat roles regardless of case or spacing",()=>{
  assert.equal(roleFor("Gnarpy").label,"DEV");
  assert.equal(roleFor("  BOB ").label,"Modeler");
  assert.equal(roleFor("bustus").label,"Owner");
});

test("other names and invalid values have no role",()=>{
  assert.equal(roleFor("Vizarrd"),null);
  assert.equal(roleFor(""),null);
  assert.equal(roleFor(undefined),null);
  assert.equal(roleFor(42),null);
});
