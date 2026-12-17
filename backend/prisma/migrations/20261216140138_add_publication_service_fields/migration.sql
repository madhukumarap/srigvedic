-- AlterTable
ALTER TABLE `communityevent` ADD COLUMN `address` TEXT NULL,
    ADD COLUMN `imageUrl` TEXT NULL,
    ADD COLUMN `name` VARCHAR(191) NULL,
    ADD COLUMN `place` VARCHAR(191) NULL;
