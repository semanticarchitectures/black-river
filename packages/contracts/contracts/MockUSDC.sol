// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/**
 * @title MockUSDC
 * @notice Simulated USDC token for Phase 1 local development.
 *         Replaced by Tempo testnet USDC in Phase 2.
 *         6 decimal places to match real USDC.
 */
contract MockUSDC is ERC20 {
    address public owner;
    uint256 public constant FAUCET_CAP = 10_000 * 10 ** 6; // 10,000 USDC

    error Unauthorized();
    error FaucetCapExceeded();

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    constructor() ERC20("Mock USDC", "USDC") {
        owner = msg.sender;
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /**
     * @notice Mint tokens to an address. Owner only.
     */
    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    /**
     * @notice Self-serve faucet for test accounts. Capped at FAUCET_CAP per call.
     */
    function faucet(uint256 amount) external {
        if (amount > FAUCET_CAP) revert FaucetCapExceeded();
        _mint(msg.sender, amount);
    }
}
