CREATE DATABASE IF NOT EXISTS fake_profile_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE fake_profile_db;

CREATE TABLE IF NOT EXISTS profile_checks (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(60) NOT NULL,
  profile_pic TINYINT(1) NOT NULL DEFAULT 1,
  username_digit_ratio DECIMAL(5,4) NOT NULL DEFAULT 0.0000,
  full_name_words INT UNSIGNED NOT NULL DEFAULT 0,
  bio_length INT UNSIGNED NOT NULL DEFAULT 0,
  external_url TINYINT(1) NOT NULL DEFAULT 0,
  verified TINYINT(1) NOT NULL DEFAULT 0,
  business TINYINT(1) NOT NULL DEFAULT 0,
  posts_count INT UNSIGNED NOT NULL DEFAULT 0,
  followers_count INT UNSIGNED NOT NULL DEFAULT 0,
  following_count INT UNSIGNED NOT NULL DEFAULT 0,
  is_fake TINYINT(1) NOT NULL,
  prediction VARCHAR(20) NOT NULL,
  fake_probability DECIMAL(5,4) NOT NULL,
  confidence DECIMAL(5,2) NOT NULL,
  risk_level VARCHAR(10) NOT NULL,
  reasons JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX idx_profile_checks_created_at (created_at),
  INDEX idx_profile_checks_username (username),
  INDEX idx_profile_checks_is_fake (is_fake)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
