// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IFynderEscrow {
    function lockBounty(bytes32 itemId) external payable;
    function refundBounty(bytes32 itemId) external;
    function claimExpiredRefund(bytes32 itemId) external;
}

contract ReentrantAttacker {
    IFynderEscrow public immutable escrow;
    bytes32 public targetItemId;
    uint256 public attackMode; // 1 = refundBounty, 2 = claimExpiredRefund
    bool public attemptedReentry;
    bool public reentrySucceeded;

    constructor(address _escrow) {
        escrow = IFynderEscrow(_escrow);
    }

    function lock(bytes32 itemId) external payable {
        targetItemId = itemId;
        escrow.lockBounty{value: msg.value}(itemId);
    }

    function attackRefund(bytes32 itemId) external {
        targetItemId = itemId;
        attackMode = 1;
        attemptedReentry = false;
        reentrySucceeded = false;
        escrow.refundBounty(itemId);
    }

    function attackExpiredRefund(bytes32 itemId) external {
        targetItemId = itemId;
        attackMode = 2;
        attemptedReentry = false;
        reentrySucceeded = false;
        escrow.claimExpiredRefund(itemId);
    }

    receive() external payable {
        if (!attemptedReentry && attackMode != 0) {
            attemptedReentry = true;
            if (attackMode == 1) {
                (bool ok, ) = address(escrow).call(
                    abi.encodeWithSelector(IFynderEscrow.refundBounty.selector, targetItemId)
                );
                reentrySucceeded = ok;
            } else if (attackMode == 2) {
                (bool ok, ) = address(escrow).call(
                    abi.encodeWithSelector(IFynderEscrow.claimExpiredRefund.selector, targetItemId)
                );
                reentrySucceeded = ok;
            }
        }
    }
}
