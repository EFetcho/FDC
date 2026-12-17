import assert from "node:assert/strict";
import test from "node:test";
import { jobCardPath, jobListPath, jobPagePath, jobScopeFromParam, includeQuoting } from "./job-links.ts";

test("the job list defaults to confirmed and All is an explicit read", () => {
  assert.equal(jobScopeFromParam(undefined), "confirmed");
  assert.equal(jobScopeFromParam(""), "confirmed");
  assert.equal(jobScopeFromParam("0"), "confirmed");
  assert.equal(jobScopeFromParam("1"), "all");
  assert.equal(includeQuoting("confirmed"), false);
  assert.equal(includeQuoting("all"), true);
  assert.equal(jobListPath("pull", "confirmed"), "/warehouse");
  assert.equal(jobListPath("return", "confirmed"), "/warehouse?tab=returns");
  assert.equal(jobListPath("pull", "all"), "/warehouse?quoting=1");
  assert.equal(jobListPath("return", "all"), "/warehouse?tab=returns&quoting=1");
});

test("job links keep the All view when opening a card or a sheet", () => {
  assert.equal(jobCardPath("159330", "pull", "confirmed", null), "/warehouse/159330?kind=pull");
  assert.equal(jobCardPath("159330", "return", "all", null), "/warehouse/159330?kind=return&quoting=1");
  assert.equal(jobCardPath("159330", "pull", "all", "paused"), "/warehouse/159330/sheet?kind=pull&quoting=1");
  assert.equal(jobCardPath("159330", "pull", "all", "active"), "/warehouse/159330/sheet?kind=pull&quoting=1");
  assert.equal(jobCardPath("159330", "pull", "confirmed", "complete"), "/warehouse/159330?kind=pull");
  assert.equal(jobPagePath("159330", "pull", "all", true), "/warehouse/159330/sheet?kind=pull&quoting=1");
});
