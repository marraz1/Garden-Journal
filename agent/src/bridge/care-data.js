// The care-rule files the bridge reads, imported by esbuild at build time (no filesystem in the
// browser). Adding a species file means adding it here; agent/tests/bridge-actions.test.mjs fails
// when this list and data/care-rules/ differ.
import apple from "../../../data/care-rules/apple.json";
import blackCurrant from "../../../data/care-rules/black-currant.json";
import carrot from "../../../data/care-rules/carrot.json";
import cherry from "../../../data/care-rules/cherry.json";
import cucumber from "../../../data/care-rules/cucumber.json";
import gooseberry from "../../../data/care-rules/gooseberry.json";
import pear from "../../../data/care-rules/pear.json";
import plum from "../../../data/care-rules/plum.json";
import potato from "../../../data/care-rules/potato.json";
import raspberry from "../../../data/care-rules/raspberry.json";
import redCurrant from "../../../data/care-rules/red-currant.json";
import strawberry from "../../../data/care-rules/strawberry.json";
import tomato from "../../../data/care-rules/tomato.json";

export const RULE_FILES = [
  apple,
  blackCurrant,
  carrot,
  cherry,
  cucumber,
  gooseberry,
  pear,
  plum,
  potato,
  raspberry,
  redCurrant,
  strawberry,
  tomato,
];
