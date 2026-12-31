CREATE TABLE IF NOT EXISTS `SgvAstroEnrollment` (
  astroId VARCHAR(36) NOT NULL,
  astrologerId INTEGER NOT NULL,
  wantsPandit BOOLEAN NOT NULL DEFAULT FALSE,
  panditId INTEGER NULL,
  qualification MEDIUMBLOB NULL,
  experienceDoc MEDIUMBLOB NULL,
  hasQualification BOOLEAN NOT NULL DEFAULT FALSE,
  hasExperience BOOLEAN NOT NULL DEFAULT FALSE,
  linkedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (astroId),
  UNIQUE INDEX SgvAstroEnrollment_astrologerId_key (astrologerId),
  UNIQUE INDEX SgvAstroEnrollment_panditId_key (panditId)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
