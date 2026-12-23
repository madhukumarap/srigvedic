-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvAstrologer` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `nameKn` VARCHAR(191) NULL,
    `specialization` VARCHAR(191) NOT NULL,
    `languages` VARCHAR(191) NOT NULL,
    `experience` INTEGER NOT NULL DEFAULT 0,
    `bio` TEXT NULL,
    `imageUrl` TEXT NULL,
    `approved` BOOLEAN NOT NULL DEFAULT false,
    `available` BOOLEAN NOT NULL DEFAULT false,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `SgvAstrologer_userId_key`(`userId`),
    INDEX `SgvAstrologer_approved_active_available_idx`(`approved`, `active`, `available`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvConsultation` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `customerId` INTEGER NOT NULL,
    `astrologerId` INTEGER NOT NULL,
    `customerName` VARCHAR(191) NOT NULL,
    `astrologerName` VARCHAR(191) NOT NULL,
    `topic` VARCHAR(191) NOT NULL,
    `question` TEXT NOT NULL,
    `birthDate` VARCHAR(191) NULL,
    `birthTime` VARCHAR(191) NULL,
    `birthPlace` VARCHAR(191) NULL,
    `scheduledAt` DATETIME(3) NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `SgvConsultation_customerId_createdAt_idx`(`customerId`, `createdAt`),
    INDEX `SgvConsultation_astrologerId_status_idx`(`astrologerId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvConsultationMessage` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `consultationId` INTEGER NOT NULL,
    `senderId` INTEGER NOT NULL,
    `senderRole` VARCHAR(191) NOT NULL,
    `body` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `SgvConsultationMessage_consultationId_id_idx`(`consultationId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvServiceRequest` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `kind` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `panditId` INTEGER NULL,
    `panditName` VARCHAR(191) NULL,
    `contact` VARCHAR(191) NOT NULL,
    `place` VARCHAR(191) NOT NULL,
    `scheduledAt` DATETIME(3) NULL,
    `details` TEXT NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `SgvServiceRequest_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `SgvServiceRequest_kind_status_idx`(`kind`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvDirectoryLink` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `kind` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `titleKn` VARCHAR(191) NULL,
    `description` TEXT NULL,
    `url` TEXT NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `SgvDirectoryLink_kind_active_sortOrder_idx`(`kind`, `active`, `sortOrder`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvCommunity` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `ownerId` INTEGER NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `description` TEXT NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvCommunityMember` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `communityId` INTEGER NOT NULL,
    `userId` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `SgvCommunityMember_userId_idx`(`userId`),
    UNIQUE INDEX `SgvCommunityMember_communityId_userId_key`(`communityId`, `userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvCommunityPost` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `communityId` INTEGER NOT NULL,
    `authorId` INTEGER NOT NULL,
    `authorName` VARCHAR(191) NOT NULL,
    `body` TEXT NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `SgvCommunityPost_communityId_active_id_idx`(`communityId`, `active`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvShopOrder` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `items` JSON NOT NULL,
    `total` DECIMAL(12, 2) NOT NULL,
    `shippingAddress` TEXT NOT NULL,
    `contact` VARCHAR(191) NOT NULL,
    `paymentMethod` VARCHAR(191) NOT NULL DEFAULT 'COD',
    `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `SgvShopOrder_userId_createdAt_idx`(`userId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvPartnerReview` (
    `astrologerId` INTEGER NOT NULL,
    `legalName` VARCHAR(191) NOT NULL,
    `city` VARCHAR(191) NOT NULL,
    `proofType` VARCHAR(191) NOT NULL,
    `consentAt` DATETIME(3) NOT NULL,
    `reviewedAt` DATETIME(3) NULL,
    `reviewedBy` INTEGER NULL,
    `reviewNote` TEXT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,

    PRIMARY KEY (`astrologerId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `SgvAppointmentSlot` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `astrologerId` INTEGER NOT NULL,
    `startsAt` DATETIME(3) NOT NULL,
    `state` VARCHAR(191) NOT NULL DEFAULT 'OPEN',
    `consultationId` INTEGER NULL,

    UNIQUE INDEX `SgvAppointmentSlot_consultationId_key`(`consultationId`),
    INDEX `SgvAppointmentSlot_astrologerId_state_startsAt_idx`(`astrologerId`, `state`, `startsAt`),
    UNIQUE INDEX `SgvAppointmentSlot_astrologerId_startsAt_key`(`astrologerId`, `startsAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

