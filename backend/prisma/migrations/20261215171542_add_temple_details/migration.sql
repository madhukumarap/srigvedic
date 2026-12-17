-- AlterTable
ALTER TABLE `temple` ADD COLUMN `contactPhone` VARCHAR(191) NULL,
    ADD COLUMN `district` VARCHAR(191) NULL,
    ADD COLUMN `imageUrl` VARCHAR(191) NULL,
    ADD COLUMN `place` VARCHAR(191) NULL,
    MODIFY `address` TEXT NULL;
