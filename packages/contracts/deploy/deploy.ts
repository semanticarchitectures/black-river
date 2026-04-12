/**
 * Deploy script for Phase 1 — deploys MockUSDC and AuditLog to the active network.
 * ProcurementContract instances are deployed per-cycle by HardhatChainAdapter.
 *
 * Usage:
 *   npx hardhat run deploy/deploy.ts --network localhost
 *
 * Outputs addresses to stdout and to deploy/deployments.json.
 */
import { ethers } from 'hardhat';
import * as fs from 'fs';
import * as path from 'path';

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log(`Deploying with: ${deployer.address}`);
  console.log(`Network: ${(await ethers.provider.getNetwork()).name}`);

  // 1. Deploy MockUSDC
  const USDCFactory = await ethers.getContractFactory('MockUSDC');
  const usdc = await USDCFactory.deploy();
  await usdc.waitForDeployment();
  const usdcAddress = await usdc.getAddress();
  console.log(`MockUSDC deployed: ${usdcAddress}`);

  // 2. Deploy AuditLog (authorized caller will be set per-cycle by the demo script)
  //    For now, deployer is the initial broker — updated by demo script if needed
  const AuditFactory = await ethers.getContractFactory('AuditLog');
  const auditLog = await AuditFactory.deploy(deployer.address);
  await auditLog.waitForDeployment();
  const auditLogAddress = await auditLog.getAddress();
  console.log(`AuditLog deployed:  ${auditLogAddress}`);

  // Write addresses for use by demo scripts
  const deployments = {
    network: (await ethers.provider.getNetwork()).name,
    chainId: String((await ethers.provider.getNetwork()).chainId),
    deployer: deployer.address,
    MockUSDC: usdcAddress,
    AuditLog: auditLogAddress,
    deployedAt: new Date().toISOString(),
  };

  const outPath = path.join(__dirname, 'deployments.json');
  fs.writeFileSync(outPath, JSON.stringify(deployments, null, 2));
  console.log(`\nDeployments saved to ${outPath}`);
  console.log(JSON.stringify(deployments, null, 2));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
