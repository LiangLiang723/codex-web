import { readValidatedBody, setResponseHeader } from "h3";
import { defineGatewayEventHandler } from "../../utils/gateway/http/errors";
import { requireRecord } from "../../utils/gateway/http/validation/common";
import { threadBroker } from "../../utils/gateway/runtime/broker";
import { hostStore } from "../../utils/gateway/state/hosts";
import { remoteHosts } from "../../utils/gateway/state/remote-hosts";
import { codexRequest } from "../../utils/selfhost-codex-contract";
import { readCodexQuota } from "../../utils/selfhost-codex-quota";
import { checkCodex, updateCodex } from "../../utils/selfhost-codex-update";

export default defineGatewayEventHandler(async (event) => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const body = await readValidatedBody(event, (value) => codexRequest.parse(value));
  const host = requireRecord(hostStore.getWithSecret(body.hostId), "Host not found");
  const client = await threadBroker.getHostClient(host);
  const epoch = remoteHosts.key(host.id);
  if (!epoch) throw Error("SSH host is not verified");
  if (body.operation === "quota") {
    const quota = await readCodexQuota(client);
    if (epoch !== remoteHosts.key(host.id)) throw Error("SSH connection changed");
    return quota;
  }
  if (body.operation === "check") return checkCodex(host);
  return updateCodex(host, client, body.confirmation);
});
