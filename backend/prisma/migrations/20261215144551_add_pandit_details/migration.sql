/*
  Warnings:

  - A unique constraint covering the columns `[email]` on the table `Pandit` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE `pandit` ADD COLUMN `email` VARCHAR(191) NULL,
    ADD COLUMN `experience` INTEGER NULL,
    ADD COLUMN `specialization` VARCHAR(191) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `Pandit_email_key` ON `Pandit`(`email`);
