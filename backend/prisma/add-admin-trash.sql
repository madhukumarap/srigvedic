CREATE TABLE IF NOT EXISTS `SgvAdminTrash` (
  `resource` VARCHAR(40) NOT NULL,
  `recordId` INTEGER NOT NULL,
  `removedBy` INTEGER NOT NULL,
  `removedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `wasVisible` BOOLEAN NULL,
  PRIMARY KEY (`resource`, `recordId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
