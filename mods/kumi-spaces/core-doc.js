// kumi: a machine's core document `herdr-app`, where its tabs' splits are (pane-map.js): one read.
import { exec } from "herdr";
import { docValue } from "./pane-map.js";

/** @param {string | null} machine null: this computer @returns {Promise<{ doc: ReturnType<typeof docValue>, why: string }>} `why` there is none */
export async function coreDocument(machine) {
  const rpc = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "doc.get", params: { name: "herdr-app", on: machine } });
  try {
    const r = await exec("sh", ["-c", 'printf "%s\\n" "$1" | hc connect', "sh", rpc], { timeout: 3000 });
    if (r.code !== 0) return { doc: null, why: `exit ${r.code}: ${(r.stderr ?? "").split("\n")[0]}` };
    return { doc: docValue(r.stdout), why: "no document in the answer" };
  } catch (e) {
    return { doc: null, why: String(/** @type {any} */ (e)?.message ?? e) };
  }
}
