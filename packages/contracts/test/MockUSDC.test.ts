import { expect } from 'chai';
import { ethers } from 'hardhat';
import { MockUSDC } from '../typechain-types';

describe('MockUSDC', () => {
  let usdc: MockUSDC;
  let owner: any, alice: any, bob: any;

  beforeEach(async () => {
    [owner, alice, bob] = await ethers.getSigners();
    const factory = await ethers.getContractFactory('MockUSDC');
    usdc = (await factory.deploy()) as MockUSDC;
  });

  it('has correct name, symbol, and 6 decimals', async () => {
    expect(await usdc.name()).to.equal('Mock USDC');
    expect(await usdc.symbol()).to.equal('USDC');
    expect(await usdc.decimals()).to.equal(6);
  });

  describe('mint', () => {
    it('owner can mint to any address', async () => {
      await usdc.mint(alice.address, 1000n * 10n ** 6n);
      expect(await usdc.balanceOf(alice.address)).to.equal(1000n * 10n ** 6n);
    });

    it('non-owner cannot mint', async () => {
      await expect(usdc.connect(alice).mint(alice.address, 100n))
        .to.be.revertedWithCustomError(usdc, 'Unauthorized');
    });
  });

  describe('faucet', () => {
    it('allows self-serve up to FAUCET_CAP', async () => {
      const cap = await usdc.FAUCET_CAP();
      await usdc.connect(alice).faucet(cap);
      expect(await usdc.balanceOf(alice.address)).to.equal(cap);
    });

    it('rejects amounts above FAUCET_CAP', async () => {
      const cap = await usdc.FAUCET_CAP();
      await expect(usdc.connect(alice).faucet(cap + 1n))
        .to.be.revertedWithCustomError(usdc, 'FaucetCapExceeded');
    });
  });

  describe('transfer', () => {
    it('transfers between accounts', async () => {
      await usdc.mint(alice.address, 500n * 10n ** 6n);
      await usdc.connect(alice).transfer(bob.address, 200n * 10n ** 6n);
      expect(await usdc.balanceOf(alice.address)).to.equal(300n * 10n ** 6n);
      expect(await usdc.balanceOf(bob.address)).to.equal(200n * 10n ** 6n);
    });

    it('approve and transferFrom work correctly', async () => {
      await usdc.mint(alice.address, 500n * 10n ** 6n);
      await usdc.connect(alice).approve(bob.address, 200n * 10n ** 6n);
      await usdc.connect(bob).transferFrom(alice.address, bob.address, 200n * 10n ** 6n);
      expect(await usdc.balanceOf(bob.address)).to.equal(200n * 10n ** 6n);
    });
  });
});
