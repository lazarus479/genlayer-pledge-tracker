// PledgeTracker 를 GenLayer Studionet 에 배포하고, 실제 웹 증거로 1건을 생성·판정해 본다.
// - 지갑: dogeos-auto 의 지갑 A (EVM). 개인키는 메모리에서만 쓰고 출력/저장하지 않는다.
// - Studionet 은 무료 개발 네트워크라 내장 faucet(sim_fundAccount)으로 테스트 GEN 을 받는다.
// 사용: node deploy_studionet.mjs            (배포 + 데모)
//       node deploy_studionet.mjs --demo-only (기존 배포 주소로 데모만)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createClient, createAccount } from "genlayer-js";
import { studionet } from "genlayer-js/chains";

const here = new URL(".", import.meta.url);
const OUT = new URL("deployment.json", here);
const DEMO_ONLY = process.argv.includes("--demo-only");

function loadAccount() {
  const keys = JSON.parse(readFileSync(new URL("../dogeos-auto/keys.json", here), "utf8"));
  let pk = String(keys?.A?.private_key ?? "").trim();
  if (!pk.startsWith("0x")) pk = "0x" + pk;
  if (!/^0x[0-9a-fA-F]{64}$/.test(pk)) throw new Error("지갑 A 개인키 형식 오류");
  return createAccount(pk);
}

async function waitOk(client, hash, label) {
  const tx = await client.waitForTransactionReceipt({ hash, waitUntil: "decided", interval: 5000, retries: 120 });
  const status = tx.statusName ?? tx.status;
  const result = tx.txExecutionResultName ?? tx.resultName ?? "";
  console.log(`${label}: ${status} ${result}`);
  if (/FAIL|ERROR|UNDETERMINED|CANCELED/i.test(`${status} ${result}`)) throw new Error(`${label} 실패: ${status} ${result}`);
  return tx;
}

// 쓰기 트랜잭션: 시뮬레이션으로 수수료를 견적한 뒤 제출
async function write(req) {
  const est = await client.estimateTransactionFeesForWrite(req);
  return client.writeContract({ ...req, fees: { distribution: est.distribution, feeValue: est.feeValue } });
}

const account = loadAccount();
const client = createClient({ chain: studionet, account });
console.log("네트워크: studionet, 배포 지갑:", account.address.slice(0, 6) + "..." + account.address.slice(-4));

const bal = await client.getBalance({ address: account.address }).catch(() => 0n);
if (bal < 10n ** 18n) {
  await client.request({ method: "sim_fundAccount", params: [account.address, 100] });
  console.log("Studionet 내장 faucet 으로 테스트 GEN 충전");
}

let address;
if (DEMO_ONLY && existsSync(OUT)) {
  address = JSON.parse(readFileSync(OUT, "utf8")).contractAddress;
} else {
  const code = readFileSync(new URL("contracts/pledge_tracker.py", here), "utf8");
  const schema = await client.getContractSchemaForCode(code);
  console.log("스키마 확인 OK, 메서드:", Object.keys(schema.methods ?? {}).join(", "));
  const dEst = await client.estimateTransactionFees();
  const hash = await client.deployContract({ code, args: [], fees: { distribution: dEst.distribution, feeValue: dEst.feeValue } });
  const tx = await waitOk(client, hash, "배포");
  address = tx.txDataDecoded?.contractAddress ?? tx.data?.contract_address ?? tx.recipient ?? tx.to_address;
  writeFileSync(OUT, JSON.stringify({ network: "studionet", contractAddress: address, deployTx: hash, deployedAt: new Date().toISOString() }, null, 2));
  console.log("배포 주소:", address);
}

// 데모: 실제 공개 자료로 약속 1건 생성 후 판정
const deadline = Math.floor(Date.now() / 1000) + 30 * 86400;
const h1 = await write({
  address,
  functionName: "create_pledge",
  args: ["genlayer-js", "genlayer-js version 2.2.1 is published on npm", "https://registry.npmjs.org/genlayer-js/2.2.1", deadline],
});
await waitOk(client, h1, "create_pledge");
const count = Number(await client.readContract({ address, functionName: "pledge_count", args: [] }));
const id = count - 1;
const h2 = await write({ address, functionName: "resolve", args: [id] });
await waitOk(client, h2, "resolve");
console.log("약속:", await client.readContract({ address, functionName: "get_pledge", args: [id] }));
console.log("점수:", await client.readContract({ address, functionName: "get_project_score", args: ["genlayer-js"] }));
const rec = JSON.parse(readFileSync(OUT, "utf8"));
rec.demo = { pledgeId: id, createTx: h1, resolveTx: h2 };
writeFileSync(OUT, JSON.stringify(rec, null, 2));
