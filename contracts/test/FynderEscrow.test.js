const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

describe("FynderEscrow", function () {
  const FOURTEEN_DAYS = 14 * 24 * 60 * 60;

  async function deployFixture() {
    const [owner, finder, platform, stranger] = await ethers.getSigners();
    const FynderEscrow = await ethers.getContractFactory("FynderEscrow");
    const escrow = await FynderEscrow.deploy(platform.address);
    await escrow.waitForDeployment();
    return { escrow, owner, finder, platform, stranger };
  }

  it("rejects zero address platform wallet", async function () {
    const FynderEscrow = await ethers.getContractFactory("FynderEscrow");
    await expect(FynderEscrow.deploy(ethers.ZeroAddress)).to.be.revertedWith(
      "Invalid platform wallet"
    );
  });

  it("locks bounty with 14-day expiry and releases 85% Finder / 15% Fynder split", async function () {
    const { escrow, owner, finder, platform, stranger } = await deployFixture();
    const itemId = ethers.id("lost-cmrl-macbook-001");
    const handoverHash = ethers.id("dual-qr-zero-pii-proof-001");
    const bounty = ethers.parseEther("1.0");

    await expect(escrow.connect(owner).lockBounty(itemId, { value: bounty }))
      .to.emit(escrow, "BountyLocked");

    // Duplicate lock or zero-value lock rejected
    await expect(
      escrow.connect(owner).lockBounty(itemId, { value: bounty })
    ).to.be.revertedWith("Already locked");
    await expect(
      escrow.connect(owner).lockBounty(ethers.id("zero"), { value: 0 })
    ).to.be.revertedWith("Bounty must be > 0");

    // Non-owner cannot release
    await expect(
      escrow.connect(stranger).releaseBounty(itemId, finder.address, handoverHash)
    ).to.be.revertedWith("Only owner can confirm handover");

    const finderBefore = await ethers.provider.getBalance(finder.address);
    const platformBefore = await ethers.provider.getBalance(platform.address);

    await expect(
      escrow.connect(owner).releaseBounty(itemId, finder.address, handoverHash)
    )
      .to.emit(escrow, "BountyReleased")
      .withArgs(
        itemId,
        finder.address,
        ethers.parseEther("0.85"),
        ethers.parseEther("0.15"),
        handoverHash
      );

    const finderAfter = await ethers.provider.getBalance(finder.address);
    const platformAfter = await ethers.provider.getBalance(platform.address);

    expect(finderAfter - finderBefore).to.equal(ethers.parseEther("0.85"));
    expect(platformAfter - platformBefore).to.equal(ethers.parseEther("0.15"));

    // Double release / refund / expired-claim after release rejected
    await expect(
      escrow.connect(owner).releaseBounty(itemId, finder.address, handoverHash)
    ).to.be.revertedWith("Already settled");
    await expect(escrow.connect(owner).refundBounty(itemId)).to.be.revertedWith(
      "Cannot refund"
    );
    await expect(escrow.connect(stranger).claimExpiredRefund(itemId)).to.be.revertedWith(
      "Already settled"
    );
  });

  it("allows owner manual refund before settlement", async function () {
    const { escrow, owner, stranger } = await deployFixture();
    const itemId = ethers.id("lost-wallet-002");
    const bounty = ethers.parseEther("0.5");

    await escrow.connect(owner).lockBounty(itemId, { value: bounty });

    await expect(escrow.connect(stranger).refundBounty(itemId)).to.be.revertedWith(
      "Cannot refund"
    );

    await expect(escrow.connect(owner).refundBounty(itemId))
      .to.emit(escrow, "BountyRefunded")
      .withArgs(itemId, owner.address, bounty, false);
  });

  it("enforces edge guards: unknown itemId, zero itemId/finder/hash, 1 wei split, and getSplit", async function () {
    const { escrow, owner, finder } = await deployFixture();
    const missingId = ethers.id("missing-item-000");
    const itemId = ethers.id("edge-case-item-004");
    const bounty = ethers.parseEther("2.0");

    expect(await escrow.isExpired(missingId)).to.equal(false);
    await expect(
      escrow.connect(owner).releaseBounty(missingId, finder.address, ethers.id("h"))
    ).to.be.revertedWith("Bounty not found");
    await expect(escrow.connect(owner).refundBounty(missingId)).to.be.revertedWith(
      "Bounty not found"
    );

    await expect(
      escrow.connect(owner).lockBounty(ethers.ZeroHash, { value: bounty })
    ).to.be.revertedWith("Invalid itemId");

    await escrow.connect(owner).lockBounty(itemId, { value: bounty });

    await expect(
      escrow.connect(owner).releaseBounty(itemId, ethers.ZeroAddress, ethers.id("hash"))
    ).to.be.revertedWith("Invalid finder address");

    await expect(
      escrow.connect(owner).releaseBounty(itemId, finder.address, ethers.ZeroHash)
    ).to.be.revertedWith("Invalid handover hash");

    const [finderPayout, platformFee] = await escrow.getSplit(bounty);
    expect(finderPayout).to.equal(ethers.parseEther("1.7"));
    expect(platformFee).to.equal(ethers.parseEther("0.3"));

    // 1 wei micro-bounty: fee = 0, payout = 1 wei, skips zero-fee platform transfer
    const microId = ethers.id("micro-bounty-1wei");
    await escrow.connect(owner).lockBounty(microId, { value: 1n });
    await expect(
      escrow.connect(owner).releaseBounty(microId, finder.address, ethers.id("micro-hash"))
    )
      .to.emit(escrow, "BountyReleased")
      .withArgs(microId, finder.address, 1n, 0n, ethers.id("micro-hash"));
  });

  it("enforces 14-day window before anyone can trigger auto-expired refund and blocks post-refund release", async function () {
    const { escrow, owner, finder, stranger } = await deployFixture();
    const itemId = ethers.id("lost-keys-003");
    const bounty = ethers.parseEther("0.4");

    await escrow.connect(owner).lockBounty(itemId, { value: bounty });
    expect(await escrow.isExpired(itemId)).to.equal(false);

    await expect(
      escrow.connect(stranger).claimExpiredRefund(itemId)
    ).to.be.revertedWith("14-day window not expired");

    await time.increase(FOURTEEN_DAYS + 1);
    expect(await escrow.isExpired(itemId)).to.equal(true);

    const ownerBefore = await ethers.provider.getBalance(owner.address);

    await expect(escrow.connect(stranger).claimExpiredRefund(itemId))
      .to.emit(escrow, "BountyRefunded")
      .withArgs(itemId, owner.address, bounty, true);

    const ownerAfter = await ethers.provider.getBalance(owner.address);
    expect(ownerAfter - ownerBefore).to.equal(bounty);
    expect(await escrow.isExpired(itemId)).to.equal(false);

    // Double expired-claim & release after expired-refund rejected
    await expect(
      escrow.connect(stranger).claimExpiredRefund(itemId)
    ).to.be.revertedWith("Already settled");
    await expect(
      escrow.connect(owner).releaseBounty(itemId, finder.address, ethers.id("late"))
    ).to.be.revertedWith("Already settled");
  });

  it("blocks reentrancy attacks on refundBounty and claimExpiredRefund", async function () {
    const { escrow, owner } = await deployFixture();
    const Attacker = await ethers.getContractFactory("ReentrantAttacker");
    const attacker = await Attacker.deploy(await escrow.getAddress());
    await attacker.waitForDeployment();

    // Pre-fund escrow with another bounty so reentrant drainage would steal funds if unguarded
    await escrow.connect(owner).lockBounty(ethers.id("victim-bounty"), {
      value: ethers.parseEther("1.0"),
    });

    const attackItem1 = ethers.id("attacker-refund-1");
    await attacker.lock(attackItem1, { value: ethers.parseEther("0.5") });
    await attacker.attackRefund(attackItem1);
    expect(await attacker.attemptedReentry()).to.equal(true);
    expect(await attacker.reentrySucceeded()).to.equal(false);
    expect(await ethers.provider.getBalance(await escrow.getAddress())).to.equal(
      ethers.parseEther("1.0")
    );

    const attackItem2 = ethers.id("attacker-expired-2");
    await attacker.lock(attackItem2, { value: ethers.parseEther("0.5") });
    await time.increase(FOURTEEN_DAYS + 1);
    await attacker.attackExpiredRefund(attackItem2);
    expect(await attacker.attemptedReentry()).to.equal(true);
    expect(await attacker.reentrySucceeded()).to.equal(false);
    expect(await ethers.provider.getBalance(await escrow.getAddress())).to.equal(
      ethers.parseEther("1.0")
    );
  });
});
