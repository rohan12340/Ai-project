// The only entry point into three.js. Loaded with import() by View3D, never statically.
import { mountHero } from "./heroScene";
import { mountOrbit } from "./orbitScene";
import { mountCloudArch } from "./cloudArchScene";
import { mountWorkflow3D } from "./workflow3dScene";
import { mountWorkflowGraph } from "./workflowGraph3d";

const noop = { update() {}, highlight() {}, dispose() {} };

export function mountScene(kind, host, opts) {
  try {
    if (kind === "hero") return mountHero(host, opts);
    if (kind === "orbit") return mountOrbit(host, opts);
    if (kind === "cloud") return mountCloudArch(host, opts);
    // "workflow" with a nodes array is a user Workflow graph; without it, the feature-map scene.
    if (kind === "workflow") return Array.isArray(opts?.nodes) ? mountWorkflowGraph(host, opts) : mountWorkflow3D(host, opts);
    throw new Error(`Unknown 3D view kind: ${kind}`);
  } catch (error) {
    opts.onFailure?.("render-error", error);
    return noop;
  }
}
