-- Defines the MySQL schema for roles, infrastructure, users, badges, and physical access logs.

CREATE DATABASE IF NOT EXISTS badgemanagement CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE badgemanagement;

-- Role-based access control (RBAC) tables.
CREATE TABLE IF NOT EXISTS roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS access_levels (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,
  description VARCHAR(255) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS role_access (
  role_id INT NOT NULL,
  access_id INT NOT NULL,
  PRIMARY KEY (role_id, access_id),
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (access_id) REFERENCES access_levels(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Client companies and physical datacenter hierarchy (datacenter -> hall -> serverroom).
CREATE TABLE IF NOT EXISTS companies (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  contact_email VARCHAR(190),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS datacenters (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  street VARCHAR(120) NOT NULL,
  house_number VARCHAR(20) NOT NULL,
  postal_code VARCHAR(20) NOT NULL,
  city VARCHAR(100) NOT NULL,
  country VARCHAR(80) NOT NULL DEFAULT 'België'
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS halls (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  datacenter_id INT NOT NULL,
  UNIQUE KEY uq_hall_dc (name, datacenter_id),
  FOREIGN KEY (datacenter_id) REFERENCES datacenters(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS serverrooms (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  company_id INT NOT NULL,
  hall_id INT NOT NULL,
  UNIQUE KEY uq_room_hall (name, hall_id),
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  FOREIGN KEY (hall_id) REFERENCES halls(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- User accounts, badgeowner records, per-room badge grants, and scan audit logs.
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(80) NOT NULL,
  phone VARCHAR(40),
  role_id INT NOT NULL,
  company_id INT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (role_id) REFERENCES roles(id),
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS badgeowners (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  badge_code VARCHAR(64) NOT NULL UNIQUE,
  badge_type ENUM('permanent', 'temporary') NOT NULL DEFAULT 'permanent',
  status ENUM('active', 'suspended', 'revoked', 'expired') NOT NULL DEFAULT 'active',
  valid_from DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  valid_until DATETIME NOT NULL,
  emergency_contact_name VARCHAR(120) NULL,
  emergency_contact_phone VARCHAR(40) NULL,
  created_by_user_id INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS badgeowner_access (
  badgeowner_id INT NOT NULL,
  serverroom_id INT NOT NULL,
  granted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  granted_by_user_id INT NULL,
  PRIMARY KEY (badgeowner_id, serverroom_id),
  FOREIGN KEY (badgeowner_id) REFERENCES badgeowners(id) ON DELETE CASCADE,
  FOREIGN KEY (serverroom_id) REFERENCES serverrooms(id) ON DELETE CASCADE,
  FOREIGN KEY (granted_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS access_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  badgeowner_id INT NULL,
  serverroom_id INT NOT NULL,
  badge_code_scanned VARCHAR(64) NOT NULL,
  granted TINYINT(1) NOT NULL,
  reason VARCHAR(190) NOT NULL,
  scanned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (badgeowner_id) REFERENCES badgeowners(id) ON DELETE SET NULL,
  FOREIGN KEY (serverroom_id) REFERENCES serverrooms(id) ON DELETE CASCADE
) ENGINE=InnoDB;
