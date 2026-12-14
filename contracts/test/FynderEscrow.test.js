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

  it("releases bounty via proxy with exact 85%/15% wei split and enforces auth", async function () {
    const { escrow, owner: admin, finder, platform, stranger } = await deployFixture();
    const [, , , , bountyOwner] = await ethers.getSigners();
    const itemId = ethers.id("proxy-handover-item-001");
    const handoverHash = ethers.id("proxy-handover-proof-001");
    const proxyAuthHash = ethers.id("proxy-guardian-auth-001");
    const bounty = 1234567890123456789n; // odd wei amount to verify exact rounding
    const expectedFee = (bounty * 1500n) / 10000n;
    const expectedPayout = bounty - expectedFee;
    expect(expectedPayout + expectedFee).to.equal(bounty);

    // Missing bounty rejected
    await expect(
      escrow
        .connect(admin)
        .releaseBountyViaProxy(itemId, finder.address, handoverHash, proxyAuthHash)
    ).to.be.revertedWith("Bounty not found");

    await escrow.connect(bountyOwner).lockBounty(itemId, { value: bounty });

    // Stranger cannot release via proxy
    await expect(
      escrow
        .connect(stranger)
        .releaseBountyViaProxy(itemId, finder.address, handoverHash, proxyAuthHash)
    ).to.be.revertedWith("Only owner or admin can confirm proxy handover");

    // Zero proxyAuthHash rejected
    await expect(
      escrow
        .connect(bountyOwner)
        .releaseBountyViaProxy(itemId, finder.address, handoverHash, ethers.ZeroHash)
    ).to.be.revertedWith("Invalid proxy auth hash");

    const finderBefore = await ethers.provider.getBalance(finder.address);
    const platformBefore = await ethers.provider.getBalance(platform.address);

    // Admin/relayer executes proxy release
    await expect(
      escrow
        .connect(admin)
        .releaseBountyViaProxy(itemId, finder.address, handoverHash, proxyAuthHash)
    )
      .to.emit(escrow, "BountyReleased")
      .withArgs(itemId, finder.address, expectedPayout, expectedFee, handoverHash)
      .and.to.emit(escrow, "BountyReleasedViaProxy")
      .withArgs(
        itemId,
        finder.address,
        admin.address,
        expectedPayout,
        expectedFee,
        handoverHash,
        proxyAuthHash
      );

    expect(await escrow.proxyAuthHashes(itemId)).to.equal(proxyAuthHash);
    expect((await ethers.provider.getBalance(finder.address)) - finderBefore).to.equal(
      expectedPayout
    );
    expect((await ethers.provider.getBalance(platform.address)) - platformBefore).to.equal(
      expectedFee
    );

    // Double release via proxy rejected
    await expect(
      escrow
        .connect(bountyOwner)
        .releaseBountyViaProxy(itemId, finder.address, handoverHash, proxyAuthHash)
    ).to.be.revertedWith("Already settled");

    // Owner can also call releaseBountyViaProxy directly
    const itemId2 = ethers.id("proxy-handover-item-002");
    const proxyAuthHash2 = ethers.id("proxy-guardian-auth-002");
    const bounty2 = ethers.parseEther("1.0");
    await escrow.connect(bountyOwner).lockBounty(itemId2, { value: bounty2 });

    await expect(
      escrow
        .connect(bountyOwner)
        .releaseBountyViaProxy(itemId2, finder.address, handoverHash, proxyAuthHash2)
    )
      .to.emit(escrow, "BountyReleasedViaProxy")
      .withArgs(
        itemId2,
        finder.address,
        bountyOwner.address,
        ethers.parseEther("0.85"),
        ethers.parseEther("0.15"),
        handoverHash,
        proxyAuthHash2
      );
  });

  it("enforces admin-only pause/unpause while keeping refunds and expired claims unblocked", async function () {
    const { escrow, owner: admin, stranger } = await deployFixture();
    const [, , , , bountyOwner] = await ethers.getSigners();
    const itemRefund = ethers.id("paused-manual-refund-001");
    const itemExpired = ethers.id("paused-expired-refund-002");
    const itemBlocked = ethers.id("paused-blocked-lock-003");
    const bounty = ethers.parseEther("0.25");

    expect(await escrow.admin()).to.equal(admin.address);
    expect(await escrow.paused()).to.equal(false);

    // Non-admin cannot pause or unpause
    await expect(escrow.connect(stranger).pause()).to.be.revertedWith("Only admin");
    await expect(escrow.connect(bountyOwner).unpause()).to.be.revertedWith("Only admin");

    // Unpause when not paused rejected
    await expect(escrow.connect(admin).unpause()).to.be.revertedWith("Not paused");

    // Lock two bounties before pausing
    await escrow.connect(bountyOwner).lockBounty(itemRefund, { value: bounty });
    await escrow.connect(bountyOwner).lockBounty(itemExpired, { value: bounty });

    // Admin pauses contract
    await expect(escrow.connect(admin).pause())
      .to.emit(escrow, "Paused")
      .withArgs(admin.address);
    expect(await escrow.paused()).to.equal(true);
    await expect(escrow.connect(admin).pause()).to.be.revertedWith("Already paused");

    // lockBounty is blocked while paused
    await expect(
      escrow.connect(bountyOwner).lockBounty(itemBlocked, { value: bounty })
    ).to.be.revertedWith("Contract is paused");

    // refundBounty remains UNBLOCKED while paused
    await expect(escrow.connect(bountyOwner).refundBounty(itemRefund))
      .to.emit(escrow, "BountyRefunded")
      .withArgs(itemRefund, bountyOwner.address, bounty, false);

    // claimExpiredRefund remains UNBLOCKED while paused
    await time.increase(FOURTEEN_DAYS + 1);
    await expect(escrow.connect(stranger).claimExpiredRefund(itemExpired))
      .to.emit(escrow, "BountyRefunded")
      .withArgs(itemExpired, bountyOwner.address, bounty, true);

    // Admin unpauses; lockBounty resumes working
    await expect(escrow.connect(admin).unpause())
      .to.emit(escrow, "Unpaused")
      .withArgs(admin.address);
    expect(await escrow.paused()).to.equal(false);

    await expect(
      escrow.connect(bountyOwner).lockBounty(itemBlocked, { value: bounty })
    ).to.emit(escrow, "BountyLocked");
  });

  it("rejects direct ETH transfers and unknown fallback calls", async function () {
    const { escrow, stranger } = await deployFixture();
    const addr = await escrow.getAddress();

    await expect(
      stranger.sendTransaction({ to: addr, value: ethers.parseEther("0.1") })
    ).to.be.revertedWith("Direct ETH transfers not allowed");

    await expect(
      stranger.sendTransaction({
        to: addr,
        value: ethers.parseEther("0.1"),
        data: "0xdeadbeef",
      })
    ).to.be.revertedWith("Function not found");
  });
});
