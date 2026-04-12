/**
 * Setup helper — shared initialization for demo scripts.
 * Deploys contracts to in-process Hardhat network and wires all components.
 */
import { ethers } from 'ethers';
import * as path from 'path';
import * as fs from 'fs';

// Load compiled contract artifacts
function loadArtifact(contractName: string): { abi: any[]; bytecode: string } {
  const artifactPath = path.join(
    __dirname,
    `../packages/contracts/artifacts/contracts/${contractName}.sol/${contractName}.json`
  );
  if (!fs.existsSync(artifactPath)) {
    throw new Error(
      `Artifact not found: ${artifactPath}\nRun: cd packages/contracts && npx hardhat compile`
    );
  }
  return JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
}

export async function setupLocalChain() {
  // Connect to local Hardhat node
  const provider = new ethers.JsonRpcProvider('http://localhost:8545');

  // Use well-known Hardhat test accounts, wrapped in NonceManager to prevent
  // nonce collisions when multiple transactions are sent from the same signer.
  const brokerSigner   = new ethers.NonceManager(new ethers.Wallet('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80', provider));
  const consumerSigner = new ethers.NonceManager(new ethers.Wallet('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d', provider));
  const brokerAddress   = await brokerSigner.getAddress();
  const consumerAddress = await consumerSigner.getAddress();

  console.log(`Broker:   ${brokerAddress}`);
  console.log(`Consumer: ${consumerAddress}`);

  // Deploy MockUSDC
  const usdcArtifact = loadArtifact('MockUSDC');
  const usdcFactory = new ethers.ContractFactory(usdcArtifact.abi, usdcArtifact.bytecode, brokerSigner);
  const usdc = await usdcFactory.deploy();
  await usdc.waitForDeployment();
  const usdcAddress = await usdc.getAddress();
  console.log(`MockUSDC: ${usdcAddress}`);

  // Mint USDC for consumer (5,000 USDC)
  const mintTx = await (usdc as any).mint(consumerAddress, 5_000n * 10n ** 6n);
  await mintTx.wait();
  console.log(`Minted 5,000 USDC to consumer`);

  // Deploy AuditLog — broker is authorized caller
  const auditArtifact = loadArtifact('AuditLog');
  const auditFactory = new ethers.ContractFactory(auditArtifact.abi, auditArtifact.bytecode, brokerSigner);
  const auditLog = await auditFactory.deploy(brokerAddress);
  await auditLog.waitForDeployment();
  const auditLogAddress = await auditLog.getAddress();
  console.log(`AuditLog: ${auditLogAddress}`);

  const procurementArtifact = loadArtifact('ProcurementContract');

  return {
    provider,
    brokerSigner,
    consumerSigner,
    usdcAddress,
    auditLogAddress,
    procurementBytecode: procurementArtifact.bytecode,
  };
}
