-- AlterTable
ALTER TABLE `publication` ADD COLUMN `category` VARCHAR(191) NULL,
    ADD COLUMN `coverImageUrl` TEXT NULL,
    ADD COLUMN `fileUrl` TEXT NULL;
