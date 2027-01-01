-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvRoleGrant` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `role` VARCHAR(30) NOT NULL,
    `profile` JSON NOT NULL,
    `state` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `revision` INTEGER NOT NULL DEFAULT 1,
    `scopes` JSON NOT NULL,
    `panditId` INTEGER NULL,
    `note` TEXT NULL,
    `verifiedBy` INTEGER NULL,
    `verificationId` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `SgvRoleGrant_panditId_key`(`panditId`),
    UNIQUE INDEX `SgvRoleGrant_userId_role_key`(`userId`, `role`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvPartnerVerification` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `payout` LONGBLOB NOT NULL,
    `identity` LONGBLOB NOT NULL,
    `certificate` LONGBLOB NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `SgvPartnerVerification_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvPartnerListing` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `role` VARCHAR(30) NOT NULL,
    `state` VARCHAR(191) NOT NULL DEFAULT 'DRAFT',
    `draft` JSON NOT NULL,
    `published` JSON NULL,
    `photo` LONGBLOB NULL,
    `livePhoto` LONGBLOB NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `publicId` INTEGER NULL,
    `note` TEXT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `SgvPartnerListing_userId_role_idx`(`userId`, `role`),
    UNIQUE INDEX `SgvPartnerListing_role_publicId_key`(`role`, `publicId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvDuty` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `kind` VARCHAR(30) NOT NULL,
    `role` VARCHAR(30) NOT NULL,
    `recordId` INTEGER NOT NULL,
    `itemId` INTEGER NOT NULL DEFAULT 0,
    `scopeId` INTEGER NULL,
    `userId` INTEGER NULL,
    `listingId` INTEGER NULL,
    `customerId` INTEGER NOT NULL,
    `batch` VARCHAR(191) NULL,
    `info` JSON NOT NULL,
    `state` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `SgvDuty_userId_role_idx`(`userId`, `role`),
    INDEX `SgvDuty_listingId_batch_idx`(`listingId`, `batch`),
    UNIQUE INDEX `SgvDuty_kind_recordId_itemId_key`(`kind`, `recordId`, `itemId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvFacility` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(191) NOT NULL,
    `templeId` INTEGER NOT NULL,
    `address` TEXT NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvRoomLink` (
    `roomId` INTEGER NOT NULL,
    `facilityId` INTEGER NOT NULL,
    `readiness` VARCHAR(191) NOT NULL DEFAULT 'READY',

    PRIMARY KEY (`roomId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvTempleInfo` (
    `templeId` INTEGER NOT NULL,
    `timings` VARCHAR(191) NOT NULL,
    `seva` TEXT NOT NULL,

    PRIMARY KEY (`templeId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvActivity` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `actorId` INTEGER NOT NULL,
    `userId` INTEGER NULL,
    `action` VARCHAR(191) NOT NULL,
    `reference` VARCHAR(191) NOT NULL,
    `message` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `SgvActivity_userId_id_idx`(`userId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvRefundCase` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `target` VARCHAR(191) NOT NULL,
    `reference` VARCHAR(191) NOT NULL,
    `actorId` INTEGER NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `SgvRefundCase_target_key`(`target`),
    UNIQUE INDEX `SgvRefundCase_reference_key`(`reference`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

