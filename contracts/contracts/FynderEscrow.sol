// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title FynderEscrow
 * @notice Voluntary lost-and-found bounty escrow with 85% Finder / 15% Fynder split,
 *         zero-PII handover hash commitment, and 14-day time-locked auto-refund.
 */
contract FynderEscrow {
    address public platformWallet;
    uint256 public constant PLATFORM_FEE_BPS = 1500; // 15% Fynder, 85% Finder
    uint256 public constant AUTO_REFUND_WINDOW = 14 days;

    uint256 private _lock = 1;

    struct Bounty {
        address owner;
        address finder;
        uint256 amount;
        uint256 expiresAt;
        bytes32 handoverHash;
        bool released;
        bool refunded;
    }

    mapping(bytes32 => Bounty) public bounties;

    event BountyLocked(
        bytes32 indexed itemId,
        address indexed owner,
        uint256 amount,
        uint256 expiresAt
    );
    event BountyReleased(
        bytes32 indexed itemId,
        address indexed finder,
        uint256 finderPayout,
        uint256 platformFee,
        bytes32 handoverHash
    );
    event BountyRefunded(
        bytes32 indexed itemId,
        address indexed owner,
        uint256 amount,
        bool autoExpired
    );

    modifier nonReentrant() {
        require(_lock == 1, "ReentrancyGuard: reentrant call");
        _lock = 2;
        _;
        _lock = 1;
    }

    constructor(address _platformWallet) {
        require(_platformWallet != address(0), "Invalid platform wallet");
        platformWallet = _platformWallet;
    }

    function lockBounty(bytes32 itemId) external payable nonReentrant {
        require(itemId != bytes32(0), "Invalid itemId");
        require(msg.value > 0, "Bounty must be > 0");
        require(bounties[itemId].owner == address(0), "Already locked");

        uint256 expiresAt = block.timestamp + AUTO_REFUND_WINDOW;
        bounties[itemId] = Bounty({
            owner: msg.sender,
            finder: address(0),
            amount: msg.value,
            expiresAt: expiresAt,
            handoverHash: bytes32(0),
            released: false,
            refunded: false
        });

        emit BountyLocked(itemId, msg.sender, msg.value, expiresAt);
    }

    function releaseBounty(
        bytes32 itemId,
        address payable finder,
        bytes32 handoverHash
    ) external nonReentrant {
        Bounty storage b = bounties[itemId];
        require(b.owner != address(0), "Bounty not found");
        require(msg.sender == b.owner, "Only owner can confirm handover");
        require(!b.released && !b.refunded, "Already settled");
        require(finder != address(0), "Invalid finder address");
        require(handoverHash != bytes32(0), "Invalid handover hash");

        b.finder = finder;
        b.handoverHash = handoverHash;
        b.released = true;

        uint256 fee = (b.amount * PLATFORM_FEE_BPS) / 10000;
        uint256 payout = b.amount - fee;

        if (fee > 0) {
            (bool feeOk, ) = payable(platformWallet).call{value: fee}("");
            require(feeOk, "Platform fee transfer failed");
        }

        (bool payoutOk, ) = finder.call{value: payout}("");
        require(payoutOk, "Finder payout transfer failed");

        emit BountyReleased(itemId, finder, payout, fee, handoverHash);
    }

    function refundBounty(bytes32 itemId) external nonReentrant {
        Bounty storage b = bounties[itemId];
        require(b.owner != address(0), "Bounty not found");
        require(msg.sender == b.owner && !b.released && !b.refunded, "Cannot refund");

        b.refunded = true;
        uint256 refundAmount = b.amount;

        (bool ok, ) = payable(b.owner).call{value: refundAmount}("");
        require(ok, "Refund transfer failed");

        emit BountyRefunded(itemId, b.owner, refundAmount, false);
    }

    function claimExpiredRefund(bytes32 itemId) external nonReentrant {
        Bounty storage b = bounties[itemId];
        require(b.owner != address(0) && !b.released && !b.refunded, "Already settled");
        require(block.timestamp >= b.expiresAt, "14-day window not expired");

        b.refunded = true;
        uint256 refundAmount = b.amount;

        (bool ok, ) = payable(b.owner).call{value: refundAmount}("");
        require(ok, "Expired refund transfer failed");

        emit BountyRefunded(itemId, b.owner, refundAmount, true);
    }

    function isExpired(bytes32 itemId) external view returns (bool) {
        Bounty storage b = bounties[itemId];
        if (b.owner == address(0) || b.released || b.refunded) {
            return false;
        }
        return block.timestamp >= b.expiresAt;
    }

    function getSplit(
        uint256 amount
    ) external pure returns (uint256 finderPayout, uint256 platformFee) {
        platformFee = (amount * PLATFORM_FEE_BPS) / 10000;
        finderPayout = amount - platformFee;
    }
}
