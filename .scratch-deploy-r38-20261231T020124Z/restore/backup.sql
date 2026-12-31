-- MySQL dump 10.13  Distrib 8.4.13, for Linux (x86_64)
--
-- Host: localhost    Database: factoryhr
-- ------------------------------------------------------
-- Server version	8.4.13

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Table structure for table `assignments`
--

DROP TABLE IF EXISTS `assignments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `assignments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `org_unit_id` bigint unsigned NOT NULL,
  `position_id` bigint unsigned DEFAULT NULL,
  `manager_assignment_id` bigint unsigned DEFAULT NULL,
  `assignment_type` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `is_primary` tinyint(1) NOT NULL DEFAULT '0',
  `valid_from` date NOT NULL,
  `valid_to` date NOT NULL DEFAULT '9999-12-31',
  `recorded_at` datetime(6) NOT NULL,
  `superseded_at` datetime(6) DEFAULT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MANUAL',
  `source_id` bigint unsigned DEFAULT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  `updated_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `assignments_manager_asof_idx` (`manager_assignment_id`,`valid_from`,`valid_to`),
  KEY `assignments_employment_id_index` (`employment_id`),
  KEY `assignments_org_unit_id_index` (`org_unit_id`),
  KEY `assignments_position_id_index` (`position_id`),
  KEY `assignments_manager_assignment_id_index` (`manager_assignment_id`),
  KEY `assignments_superseded_at_index` (`superseded_at`),
  CONSTRAINT `assignments_valid_range_check` CHECK ((`valid_from` < `valid_to`))
) ENGINE=InnoDB AUTO_INCREMENT=21 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `assignments`
--

LOCK TABLES `assignments` WRITE;
/*!40000 ALTER TABLE `assignments` DISABLE KEYS */;
INSERT INTO `assignments` VALUES (1,1,3,NULL,NULL,'PRIMARY',1,'2026-01-01','9999-12-31','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(2,2,3,NULL,1,'PRIMARY',1,'2026-01-01','9999-12-31','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(3,3,3,NULL,1,'PRIMARY',1,'2026-01-01','9999-12-31','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(4,3,4,NULL,NULL,'SECONDMENT',0,'2026-02-01','2026-03-01','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(5,4,3,NULL,1,'PRIMARY',1,'2026-01-01','9999-12-31','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(6,5,3,NULL,1,'PRIMARY',1,'2026-01-01','9999-12-31','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(7,6,3,NULL,NULL,'PRIMARY',1,'2026-01-01','2026-12-01','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(8,6,4,NULL,NULL,'PRIMARY',1,'2026-12-01','9999-12-31','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(9,1001,1,NULL,NULL,'PRIMARY',1,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',1,NULL,NULL),(10,1002,102,NULL,9,'PRIMARY',1,'2020-02-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',2,NULL,NULL),(11,1003,103,NULL,9,'PRIMARY',1,'2020-03-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',3,NULL,NULL),(12,1004,2,NULL,9,'PRIMARY',1,'2020-04-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',4,NULL,NULL),(13,1005,3,NULL,12,'PRIMARY',1,'2021-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',5,NULL,NULL),(14,1006,107,NULL,13,'PRIMARY',1,'2021-06-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',6,NULL,NULL),(15,1007,107,NULL,13,'PRIMARY',1,'2022-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',7,NULL,NULL),(16,1008,4,NULL,9,'PRIMARY',1,'2022-03-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',8,NULL,NULL),(17,1009,4,NULL,9,'PRIMARY',1,'2022-07-01','9999-12-31','2026-12-30 22:55:23.000000',NULL,'MIGRATION',9,NULL,NULL),(18,1010,106,NULL,9,'PRIMARY',1,'2023-01-01','9999-12-31','2026-12-30 22:55:23.000000',NULL,'MIGRATION',10,NULL,NULL),(19,1011,106,NULL,9,'PRIMARY',1,'2023-06-01','9999-12-31','2026-12-30 22:55:23.000000',NULL,'MIGRATION',11,NULL,NULL),(20,1012,3,NULL,13,'PRIMARY',1,'2025-09-01','9999-12-31','2026-12-30 22:55:23.000000',NULL,'MIGRATION',12,NULL,NULL);
/*!40000 ALTER TABLE `assignments` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `attendance_corrections`
--

DROP TABLE IF EXISTS `attendance_corrections`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `attendance_corrections` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `business_date` date NOT NULL,
  `requested_by` bigint unsigned NOT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `corrected_punches_json` json NOT NULL,
  `case_id` bigint unsigned NOT NULL,
  `applied_at` timestamp(6) NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `attendance_corrections_case_id_unique` (`case_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `attendance_corrections`
--

LOCK TABLES `attendance_corrections` WRITE;
/*!40000 ALTER TABLE `attendance_corrections` DISABLE KEYS */;
/*!40000 ALTER TABLE `attendance_corrections` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `attendance_days`
--

DROP TABLE IF EXISTS `attendance_days`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `attendance_days` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `business_date` date NOT NULL,
  `shift_template_id` bigint unsigned DEFAULT NULL,
  `scheduled_minutes` int unsigned NOT NULL DEFAULT '0',
  `worked_minutes` int unsigned NOT NULL DEFAULT '0',
  `overtime_minutes` int unsigned NOT NULL DEFAULT '0',
  `late_minutes` int unsigned NOT NULL DEFAULT '0',
  `early_leave_minutes` int unsigned NOT NULL DEFAULT '0',
  `absence_minutes` int unsigned NOT NULL DEFAULT '0',
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `rule_version` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `calculated_at` timestamp(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `attendance_days_employment_id_business_date_unique` (`employment_id`,`business_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `attendance_days`
--

LOCK TABLES `attendance_days` WRITE;
/*!40000 ALTER TABLE `attendance_days` DISABLE KEYS */;
/*!40000 ALTER TABLE `attendance_days` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `attendance_devices`
--

DROP TABLE IF EXISTS `attendance_devices`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `attendance_devices` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `adapter` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `health` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'UNKNOWN',
  `last_seen_at` timestamp(6) NULL DEFAULT NULL,
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `attendance_devices_code_unique` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `attendance_devices`
--

LOCK TABLES `attendance_devices` WRITE;
/*!40000 ALTER TABLE `attendance_devices` DISABLE KEYS */;
/*!40000 ALTER TABLE `attendance_devices` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `attendance_period_closures`
--

DROP TABLE IF EXISTS `attendance_period_closures`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `attendance_period_closures` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `month` varchar(7) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CLOSED',
  `closed_by` bigint unsigned DEFAULT NULL,
  `reopened_by` bigint unsigned DEFAULT NULL,
  `closed_at` timestamp NULL DEFAULT NULL,
  `reopened_at` timestamp NULL DEFAULT NULL,
  `reopen_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `current_fact_version_id` bigint unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `attendance_period_closures_month_unique` (`month`),
  KEY `attendance_period_closures_current_fact_version_id_index` (`current_fact_version_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `attendance_period_closures`
--

LOCK TABLES `attendance_period_closures` WRITE;
/*!40000 ALTER TABLE `attendance_period_closures` DISABLE KEYS */;
/*!40000 ALTER TABLE `attendance_period_closures` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `attendance_recalculation_jobs`
--

DROP TABLE IF EXISTS `attendance_recalculation_jobs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `attendance_recalculation_jobs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `month` varchar(7) COLLATE utf8mb4_unicode_ci NOT NULL,
  `requested_from` date NOT NULL,
  `requested_to` date NOT NULL,
  `processable_from` date DEFAULT NULL,
  `processable_to` date DEFAULT NULL,
  `employment_id` bigint unsigned DEFAULT NULL,
  `requested_by` bigint unsigned NOT NULL,
  `requested_auth_version` int unsigned NOT NULL,
  `status` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'QUEUED',
  `cursor_offset` int unsigned NOT NULL DEFAULT '0',
  `cursor_date` date DEFAULT NULL,
  `cursor_employment_id` bigint unsigned NOT NULL DEFAULT '0',
  `claim_token` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `claim_delivery_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `lease_expires_at` timestamp(6) NULL DEFAULT NULL,
  `processed_units` int unsigned NOT NULL DEFAULT '0',
  `failed_units` int unsigned NOT NULL DEFAULT '0',
  `total_units` int unsigned NOT NULL DEFAULT '0',
  `failure_reason` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `not_processed_json` json DEFAULT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `attendance_recalculation_status_idx` (`status`,`id`),
  KEY `attendance_recalculation_scope_idx` (`month`,`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `attendance_recalculation_jobs`
--

LOCK TABLES `attendance_recalculation_jobs` WRITE;
/*!40000 ALTER TABLE `attendance_recalculation_jobs` DISABLE KEYS */;
/*!40000 ALTER TABLE `attendance_recalculation_jobs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `attendance_rule_versions`
--

DROP TABLE IF EXISTS `attendance_rule_versions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `attendance_rule_versions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `version` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `config_json` json NOT NULL,
  `effective_from` date NOT NULL,
  `checksum` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `attendance_rule_versions_version_unique` (`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `attendance_rule_versions`
--

LOCK TABLES `attendance_rule_versions` WRITE;
/*!40000 ALTER TABLE `attendance_rule_versions` DISABLE KEYS */;
/*!40000 ALTER TABLE `attendance_rule_versions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `audit_events`
--

DROP TABLE IF EXISTS `audit_events`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `audit_events` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `actor_user_id` bigint unsigned DEFAULT NULL,
  `actor_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'USER',
  `action` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `aggregate_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `aggregate_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `before_json` json DEFAULT NULL,
  `after_json` json DEFAULT NULL,
  `metadata_json` json DEFAULT NULL,
  `ip` varchar(45) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `user_agent` text COLLATE utf8mb4_unicode_ci,
  `request_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `occurred_at` timestamp NOT NULL,
  PRIMARY KEY (`id`),
  KEY `audit_events_aggregate_type_aggregate_id_index` (`aggregate_type`,`aggregate_id`),
  KEY `audit_events_actor_user_id_index` (`actor_user_id`),
  KEY `audit_events_request_id_index` (`request_id`),
  KEY `audit_events_occurred_at_index` (`occurred_at`)
) ENGINE=InnoDB AUTO_INCREMENT=54 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `audit_events`
--

LOCK TABLES `audit_events` WRITE;
/*!40000 ALTER TABLE `audit_events` DISABLE KEYS */;
INSERT INTO `audit_events` VALUES (1,1,'USER','authorization.snapshot.replayed','user','1',NULL,NULL,'{\"reason\": \"cli.role.bound\", \"to_version\": 2, \"from_version\": 1, \"role_binding_count\": 1}',NULL,NULL,NULL,'2026-12-30 22:54:50'),(2,1,'USER','install.completed','company_profile','1',NULL,NULL,'{\"steps\": [{\"name\": \"company_profile\", \"detail\": \"id=1\", \"status\": \"SKIPPED\"}, {\"name\": \"root_org_unit\", \"detail\": \"id=1\", \"status\": \"CREATED\"}, {\"name\": \"capabilities\", \"detail\": \"Published catalog version 1: 206 capabilities, 38 pages, 17 directories, 55 published nodes, 213 actions; affected 0 user(s), replayed 0 user(s).\\npublished-node summary: pages=38 directories=17 total=55\", \"status\": \"CREATED\"}, {\"name\": \"role_presets\", \"detail\": \"Role presets seeded: created=0 skipped=0 page_grants=0 ui_grants=0.\\nEMPLOYEE is not auto-created; existing ordinary presets were not reset.\", \"status\": \"CREATED\"}, {\"name\": \"workflow_templates\", \"detail\": \"Seeded 10 workflow template(s) for the company.\", \"status\": \"CREATED\"}, {\"name\": \"lifecycle_templates\", \"detail\": \"Lifecycle templates and checklist defaults are seeded.\", \"status\": \"CREATED\"}, {\"name\": \"people_workflow_templates\", \"detail\": \"People workflow templates are ready.\", \"status\": \"CREATED\"}, {\"name\": \"engagement_workflow_templates\", \"detail\": \"Engagement workflow templates are ready.\", \"status\": \"CREATED\"}, {\"name\": \"talent_workflow_templates\", \"detail\": \"Talent workflow templates are ready.\", \"status\": \"CREATED\"}, {\"name\": \"leave_types\", \"detail\": \"Seeded 3 leave type(s) and 3 default policy version(s) for the company.\", \"status\": \"CREATED\"}, {\"name\": \"calendar\", \"detail\": \"Company calendar configured (Asia/Shanghai).\\nSTANDARD shift created.\\nNo --holidays-file supplied: the calendar has no public holidays yet.\", \"status\": \"CREATED\"}, {\"name\": \"payroll_parameters\", \"detail\": \"--approved-by/--payroll-year not supplied\", \"status\": \"SKIPPED\"}, {\"name\": \"administrator\", \"detail\": \"id=1\", \"status\": \"CREATED\"}, {\"name\": \"administrator_role\", \"detail\": \"Bound SUPER_ADMIN to user 1 for 30 day(s).\", \"status\": \"CREATED\"}, {\"name\": \"superadmin_baseline\", \"detail\": \"user=demo.admin role=SUPER_ADMIN pages=38/38 capabilities=206/206 wildcard=yes roles=1 bindings_company=yes\\nSuperadmin baseline OK: pages=all capabilities=all wildcard=yes roles>=1 company=yes\", \"status\": \"CREATED\"}, {\"name\": \"administrator_mfa\", \"detail\": \"administrator_mfa=SKIPPED (IAM_MFA_ENABLED=false)\", \"status\": \"SKIPPED\"}]}',NULL,NULL,NULL,'2026-12-30 22:54:50'),(3,1,'USER','people.employee.exported','employee_export','db59e28fca74ef5d11b5dd2df0c5d2fc63e259332c72581266b872ee37cee861',NULL,'{\"q\": null, \"as_of\": \"2026-12-31\", \"fields\": [\"employee_no\", \"person_name\", \"status\", \"hire_date\", \"org_unit_name\", \"position_title\"], \"format\": \"CSV\", \"status\": null, \"row_count\": 18, \"org_unit_id\": null, \"include_archived\": false}',NULL,NULL,NULL,'01MB4KB39YCYBZRA7GYMKTZY9F','2026-12-30 23:07:39'),(4,1,'USER','people.contract.exported','employment_contract','2026-12-31',NULL,'{\"rows\": 0, \"as_of\": \"2026-12-31\"}','{\"phase\": \"FILE_GENERATED\", \"filename\": \"employment-contracts-2026-12-31.csv\"}',NULL,NULL,'01MB4KB3DM4M332GX0YTCY6RKV','2026-12-30 23:07:39'),(5,1,'USER','org.unit.exported','org_unit','2026-12-31',NULL,'{\"rows\": 8, \"as_of\": \"2026-12-31\"}',NULL,NULL,NULL,'01MB4KB6RFDMDN471P37JPC3VH','2026-12-30 23:07:43'),(6,1,'USER','org.position.exported','position','2026-12-31',NULL,'{\"rows\": 0, \"as_of\": \"2026-12-31\"}',NULL,NULL,NULL,'01MB4KB87AX978WFW69K7TQMBC','2026-12-30 23:07:44'),(7,1,'USER','recruitment.requisition.exported','recruitment_requisition','2026-12-31',NULL,'{\"rows\": 0}',NULL,NULL,NULL,'01MB4KB8P8PTETH66VR0NJVS9M','2026-12-30 23:07:45'),(8,1,'USER','time.attendance.exported','attendance_export','06da2ce46c11c716ab0d9dc87ffc118d94f96802f0ac0b51cde68b153095bff9',NULL,'{\"to\": \"2026-12-31\", \"from\": \"2026-12-01\", \"fields\": [\"employee_no\", \"employee_name\", \"business_date\", \"status\", \"first_in\", \"last_out\", \"late_minutes\", \"early_leave_minutes\", \"absence_minutes\"], \"format\": \"CSV\", \"row_count\": 0, \"employment_id\": null}',NULL,NULL,NULL,'01MB4KKJGEH19RHXZWVA45JMQ6','2026-12-30 23:12:17'),(9,1,'USER','time.attendance.exported','attendance_export','06da2ce46c11c716ab0d9dc87ffc118d94f96802f0ac0b51cde68b153095bff9',NULL,'{\"to\": \"2026-12-31\", \"from\": \"2026-12-01\", \"fields\": [\"employee_no\", \"employee_name\", \"business_date\", \"status\", \"first_in\", \"last_out\", \"late_minutes\", \"early_leave_minutes\", \"absence_minutes\"], \"format\": \"CSV\", \"row_count\": 0, \"employment_id\": null}',NULL,NULL,NULL,'01MB4KKSN7R30H1THN10880JBA','2026-12-30 23:12:24'),(10,1,'USER','engagement.notice.created','notice','1',NULL,'{\"status\": \"DRAFT\", \"audience_type\": \"ALL\", \"audience_count\": 7}',NULL,NULL,NULL,'01MB4KNASK26Z9252W8KY5G8GH','2026-12-30 23:13:15'),(11,1,'USER','engagement.notice.submitted','notice','1',NULL,'{\"case_id\": 1, \"case_no\": \"CASE-20261230-000001\"}',NULL,NULL,NULL,'01MB4KNTD6ZA6FX6N0ASQTJM35','2026-12-30 23:13:31'),(12,2,'USER','workflow.decision.recorded','case','1',NULL,'{\"action\": \"APPROVE\", \"decision_id\": 1, \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}',NULL,NULL,NULL,'01MB4KQJMP67E90BS1KF48QVNQ','2026-12-30 23:14:28'),(13,2,'USER','engagement.notice.published','notice','1',NULL,'{\"recipient_count\": 7}','{\"executor_id\": \"2\", \"executor_kind\": \"HUMAN\"}',NULL,NULL,'01MB4KRQQFDVFMRVQKDBKT1ANR','2026-12-30 23:15:06'),(14,1,'USER','engagement.notification.read','notification','1',NULL,'{\"read\": true}','{\"type\": \"NOTICE_PUBLISHED\"}',NULL,NULL,'01MB4KRVCXN2Q3HQFAWBYCEBCC','2026-12-30 23:15:10'),(15,2,'USER','engagement.notification.read','notification','2',NULL,'{\"read\": true}','{\"type\": \"NOTICE_PUBLISHED\"}',NULL,NULL,'01MB4KSRYKSF898E0GMYCKRWV3','2026-12-30 23:15:40'),(16,1,'USER','engagement.notice.created','notice','2',NULL,'{\"status\": \"DRAFT\", \"audience_type\": \"ALL\", \"audience_count\": 7}',NULL,NULL,NULL,'01MB4KWAYJ9HW4MG86YWMJENXN','2026-12-30 23:17:04'),(17,1,'USER','engagement.notice.submitted','notice','2',NULL,'{\"case_id\": 2, \"case_no\": \"CASE-20261230-000002\"}',NULL,NULL,NULL,'01MB4KWB1VRM91ACBAHFA65F38','2026-12-30 23:17:04'),(18,2,'USER','workflow.decision.recorded','case','2',NULL,'{\"action\": \"APPROVE\", \"decision_id\": 2, \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}',NULL,NULL,NULL,'01MB4KWCK1GAX2E8KZW91Q1P00','2026-12-30 23:17:06'),(19,1,'USER','engagement.notice.published','notice','2',NULL,'{\"recipient_count\": 7}','{\"executor_id\": \"1\", \"executor_kind\": \"HUMAN\"}',NULL,NULL,'01MB4KWCQ2VGMDHH3M753CQRTJ','2026-12-30 23:17:06'),(20,1,'USER','engagement.notification.read','notification','8',NULL,'{\"read\": true}','{\"type\": \"NOTICE_PUBLISHED\"}',NULL,NULL,'01MB4KWRCN9NBQDB29C83JD9WE','2026-12-30 23:17:18'),(21,2,'USER','engagement.notification.read','notification','9',NULL,'{\"read\": true}','{\"type\": \"NOTICE_PUBLISHED\"}',NULL,NULL,'01MB4KYS3E5XC8V6HN7A7AERVT','2026-12-30 23:18:24'),(22,3,'USER','engagement.notification.read','notification','10',NULL,'{\"read\": true}','{\"type\": \"NOTICE_PUBLISHED\"}',NULL,NULL,'01MB4M11SWCKA82T1HTAE02CQZ','2026-12-30 23:19:39'),(23,3,'USER','engagement.notification.read','notification','3',NULL,'{\"read\": true}','{\"type\": \"NOTICE_PUBLISHED\"}',NULL,NULL,'01MB4M11X0X6ABZRZRWEWGBHY3','2026-12-30 23:19:39'),(24,1,'USER','engagement.notice.created','notice','3',NULL,'{\"status\": \"DRAFT\", \"audience_type\": \"ALL\", \"audience_count\": 7}',NULL,NULL,NULL,'01MB4M1VN9NVMJ35HVZVGXW7FQ','2026-12-30 23:20:05'),(25,1,'USER','engagement.notice.submitted','notice','3',NULL,'{\"case_id\": 3, \"case_no\": \"CASE-20261230-000003\"}',NULL,NULL,NULL,'01MB4M1VRCF01RR0Z5W70GHJW4','2026-12-30 23:20:05'),(26,2,'USER','workflow.decision.recorded','case','3',NULL,'{\"action\": \"APPROVE\", \"decision_id\": 3, \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}',NULL,NULL,NULL,'01MB4M32WB7AXX8CBC86PPH084','2026-12-30 23:20:45'),(27,1,'USER','engagement.notice.published','notice','3',NULL,'{\"recipient_count\": 7}','{\"executor_id\": \"1\", \"executor_kind\": \"HUMAN\"}',NULL,NULL,'01MB4M330NFK0AQZ3DVV5C8NZP','2026-12-30 23:20:45'),(28,1,'USER','engagement.notification.read','notification','15',NULL,'{\"read\": true}','{\"type\": \"NOTICE_PUBLISHED\"}',NULL,NULL,'01MB4M34ZT1G9NNP11X6QTQEA7','2026-12-30 23:20:47'),(29,1,'USER','engagement.notice.created','notice','4',NULL,'{\"status\": \"DRAFT\", \"audience_type\": \"ALL\", \"audience_count\": 7}',NULL,NULL,NULL,'01MB4M3JZMKGN060T4YY32MZFZ','2026-12-30 23:21:02'),(30,1,'USER','engagement.notice.submitted','notice','4',NULL,'{\"case_id\": 4, \"case_no\": \"CASE-20261230-000004\"}',NULL,NULL,NULL,'01MB4M3K2RABE238D4YQKBB4XX','2026-12-30 23:21:02'),(31,2,'USER','workflow.decision.recorded','case','4',NULL,'{\"action\": \"APPROVE\", \"decision_id\": 4, \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}',NULL,NULL,NULL,'01MB4M3MQV7X9DSJTSXB8J2A41','2026-12-30 23:21:04'),(32,1,'USER','engagement.notice.published','notice','4',NULL,'{\"recipient_count\": 7}','{\"executor_id\": \"1\", \"executor_kind\": \"HUMAN\"}',NULL,NULL,'01MB4M3MWQP8ZZ00SW4SVV178Z','2026-12-30 23:21:04'),(33,1,'USER','engagement.notification.read','notification','22',NULL,'{\"read\": true}','{\"type\": \"NOTICE_PUBLISHED\"}',NULL,NULL,'01MB4M3PX8AJBYKSD1K4CXV0DJ','2026-12-30 23:21:06'),(34,1,'USER','engagement.notice.created','notice','5',NULL,'{\"status\": \"DRAFT\", \"audience_type\": \"ALL\", \"audience_count\": 7}',NULL,NULL,NULL,'01MB4M423AKW1Q05BS757ZTY8P','2026-12-30 23:21:17'),(35,1,'USER','engagement.notice.submitted','notice','5',NULL,'{\"case_id\": 5, \"case_no\": \"CASE-20261230-000005\"}',NULL,NULL,NULL,'01MB4M426FQQPBP6YKZ37M6DN0','2026-12-30 23:21:17'),(36,2,'USER','workflow.decision.recorded','case','5',NULL,'{\"action\": \"APPROVE\", \"decision_id\": 5, \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}',NULL,NULL,NULL,'01MB4M55XDMVBJT217GHEHHF3V','2026-12-30 23:21:54'),(37,1,'USER','engagement.notice.published','notice','5',NULL,'{\"recipient_count\": 7}','{\"executor_id\": \"1\", \"executor_kind\": \"HUMAN\"}',NULL,NULL,'01MB4M57P9NHG24W3BV4QSDBKR','2026-12-30 23:21:56'),(38,1,'USER','engagement.notification.read','notification','29',NULL,'{\"read\": true}','{\"type\": \"NOTICE_PUBLISHED\"}',NULL,NULL,'01MB4M59KKXYHGPP29VMFVE7V7','2026-12-30 23:21:58'),(39,1,'USER','engagement.notice.created','notice','6',NULL,'{\"status\": \"DRAFT\", \"audience_type\": \"ALL\", \"audience_count\": 7}',NULL,NULL,NULL,'01MB4M5KKEAPYSP3RYZ83MN908','2026-12-30 23:22:08'),(40,1,'USER','engagement.notice.submitted','notice','6',NULL,'{\"case_id\": 6, \"case_no\": \"CASE-20261230-000006\"}',NULL,NULL,NULL,'01MB4M5KPNM3V7VR1VFMC6A3TJ','2026-12-30 23:22:08'),(41,2,'USER','workflow.decision.recorded','case','6',NULL,'{\"action\": \"APPROVE\", \"decision_id\": 6, \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}',NULL,NULL,NULL,'01MB4M5N8C6W9MRJ89F9A9682G','2026-12-30 23:22:10'),(42,1,'USER','engagement.notice.published','notice','6',NULL,'{\"recipient_count\": 7}','{\"executor_id\": \"1\", \"executor_kind\": \"HUMAN\"}',NULL,NULL,'01MB4M5NCDZJMZEQ2RAY3R5XT9','2026-12-30 23:22:10'),(43,1,'USER','engagement.notification.read','notification','36',NULL,'{\"read\": true}','{\"type\": \"NOTICE_PUBLISHED\"}',NULL,NULL,'01MB4M7CH25PDHED9DE7NWYP1Q','2026-12-30 23:23:06'),(44,1,'USER','engagement.notice.created','notice','7',NULL,'{\"status\": \"DRAFT\", \"audience_type\": \"ALL\", \"audience_count\": 7}',NULL,NULL,NULL,'01MB4M7S650VSXB67EQ1JSCSVA','2026-12-30 23:23:19'),(45,1,'USER','engagement.notice.submitted','notice','7',NULL,'{\"case_id\": 7, \"case_no\": \"CASE-20261230-000007\"}',NULL,NULL,NULL,'01MB4M7S9M84EG36Y3HMCGVH4A','2026-12-30 23:23:19'),(46,2,'USER','workflow.decision.recorded','case','7',NULL,'{\"action\": \"APPROVE\", \"decision_id\": 7, \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}',NULL,NULL,NULL,'01MB4M7V035655SXBX8TCJW1TR','2026-12-30 23:23:21'),(47,1,'USER','engagement.notice.published','notice','7',NULL,'{\"recipient_count\": 7}','{\"executor_id\": \"1\", \"executor_kind\": \"HUMAN\"}',NULL,NULL,'01MB4M7V4BB1GFH6JBD21KX0VN','2026-12-30 23:23:21'),(48,1,'USER','engagement.notification.read','notification','43',NULL,'{\"read\": true}','{\"type\": \"NOTICE_PUBLISHED\"}',NULL,NULL,'01MB4M7X3BV2MVXFN9ZSRJDB8C','2026-12-30 23:23:23'),(49,1,'USER','engagement.notice.created','notice','8',NULL,'{\"status\": \"DRAFT\", \"audience_type\": \"ALL\", \"audience_count\": 7}',NULL,NULL,NULL,'01MB4MK1ZHVR4YGF0MD4VZ77C0','2026-12-30 23:29:29'),(50,1,'USER','engagement.notice.created','notice','9',NULL,'{\"status\": \"DRAFT\", \"audience_type\": \"ALL\", \"audience_count\": 7}',NULL,NULL,NULL,'01MB4MKD8E0YZ51JF6DJCB1C5M','2026-12-30 23:29:40'),(51,1,'USER','engagement.notice.submitted','notice','9',NULL,'{\"case_id\": 8, \"case_no\": \"CASE-20261230-000008\"}',NULL,NULL,NULL,'01MB4MKDDMJ284QJ2R50SYD7KX','2026-12-30 23:29:40'),(52,1,'USER','reporting.subscription.created','report_subscription','1',NULL,'{\"id\": 1, \"active\": true, \"filters\": [], \"createdAt\": \"2026-12-30T23:29:56Z\", \"frequency\": \"DAILY\", \"lastRunAt\": null, \"nextRunAt\": \"2026-12-31T23:29:56Z\", \"definitionCode\": \"WORKFORCE_HEADCOUNT\", \"recipientUserId\": 1}',NULL,NULL,NULL,'01MB4MKWQEXVAY4RX1JE0KHRVC','2026-12-30 23:29:56'),(53,1,'USER','reporting.subscription.deleted','report_subscription','1','{\"id\": 1, \"active\": true, \"filters\": [], \"createdAt\": \"2026-12-30T23:29:56Z\", \"frequency\": \"DAILY\", \"lastRunAt\": null, \"nextRunAt\": \"2026-12-31T23:29:56Z\", \"definitionCode\": \"WORKFORCE_HEADCOUNT\", \"recipientUserId\": 1}',NULL,NULL,NULL,NULL,'01MB4MKWXNJZM9HSJNBZQNCNRT','2026-12-30 23:29:56');
/*!40000 ALTER TABLE `audit_events` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `auth_events`
--

DROP TABLE IF EXISTS `auth_events`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `auth_events` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned DEFAULT NULL,
  `event_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `result` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `ip` varchar(45) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `user_agent` text COLLATE utf8mb4_unicode_ci,
  `request_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `metadata_json` json DEFAULT NULL,
  `occurred_at` timestamp NOT NULL,
  PRIMARY KEY (`id`),
  KEY `auth_events_user_id_index` (`user_id`),
  KEY `auth_events_event_type_index` (`event_type`),
  KEY `auth_events_request_id_index` (`request_id`),
  KEY `auth_events_occurred_at_index` (`occurred_at`)
) ENGINE=InnoDB AUTO_INCREMENT=79 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `auth_events`
--

LOCK TABLES `auth_events` WRITE;
/*!40000 ALTER TABLE `auth_events` DISABLE KEYS */;
INSERT INTO `auth_events` VALUES (1,1,'login.succeeded','SUCCESS','192.168.144.1','curl/8.21.0','01MB4JRBF94X8E7PPYEAWK8TEY','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4JRBN4QE91R5ZAJNK679G6\"}','2026-12-30 22:57:25'),(2,1,'logout','SUCCESS','192.168.144.1','curl/8.21.0','01MB4JRZ1DZ3167M2FGBNHJMG0','{\"session_id\": \"01MB4JRBN4QE91R5ZAJNK679G6\"}','2026-12-30 22:57:45'),(3,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4K7C7RG78K6CHP87QZ4JZV','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4K7CD8Y54X3B5GV89QBH9T\"}','2026-12-30 23:05:37'),(4,1,'login.failure','FAILURE','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36','01MB4KA535ZTMD2SMQ83GRVJKX','{\"reason\": \"BAD_CREDENTIALS\"}','2026-12-30 23:07:08'),(5,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KB0BSGJBXV410FWPSKAJK','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KB0GZ6MNY86Y9MSPN5G0J\"}','2026-12-30 23:07:36'),(6,1,'login.failure','FAILURE','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36','01MB4KBHKYW42HAFBZR0DXP8DN','{\"reason\": \"BAD_CREDENTIALS\"}','2026-12-30 23:07:54'),(7,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KCGGZCSYEA7VPYFHMQW2P','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KCGPD7G1C89RNBV8YMHTX\"}','2026-12-30 23:08:26'),(8,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KCJ8K8GY67SQQ7J45QSFJ','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KCJDCNABQPMC0HQ37K0XZ\"}','2026-12-30 23:08:27'),(9,1,'login.failure','FAILURE','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36','01MB4KD0XQD2GFS6EQCEBWCRVM','{\"reason\": \"BAD_CREDENTIALS\"}','2026-12-30 23:08:42'),(10,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KDRMNPDF5RE2HBGEZF5SD','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KDRSTCNMJY7EMQMYY4FNK\"}','2026-12-30 23:09:07'),(11,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KE533HS078R8WHRD4TREW','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KE57YKBPCRK5B0KHCW3X5\"}','2026-12-30 23:09:20'),(12,3,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KF1SSG5MGSWCYMZ6MF05W','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KF1YQ0THN4VHW85JRW5WX\"}','2026-12-30 23:09:49'),(13,4,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KF425M6A487EWCEJ045JQ','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KF470BMC351KFNPKDBTC2\"}','2026-12-30 23:09:51'),(14,5,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KF56KSTQ8MDQCEVK5NY7Z','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KF5BEWXMZR92CKPZ878ZP\"}','2026-12-30 23:09:52'),(15,6,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KF6W9WN4K0851MSNG00MB','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KF71KEXM0KEB2S61Y0AJW\"}','2026-12-30 23:09:54'),(16,7,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KF8JZG637N4W0M933BG6T','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KF8QKYP1TK826HKNGXZNP\"}','2026-12-30 23:09:56'),(17,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KKH31VZCZG9Y5VFV9HBFW','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KKH7SN444DDFZTT8D61FT\"}','2026-12-30 23:12:16'),(18,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KKR9REPAAYB01ZFYVTT18','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KKREN6KG7J6DBPZ4N26BH\"}','2026-12-30 23:12:23'),(19,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KN8QPVWKTFJGFYBGWCYXW','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KN8WK5F096PYSX1KQFXRG\"}','2026-12-30 23:13:13'),(20,1,'user.created','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KNACNQ98MQVN3BM91ECFD','{\"reason\": \"AI_TEST_R38_USER\", \"target_user_id\": 8}','2026-12-30 23:13:14'),(21,1,'user.disabled','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KNAKKZGDQ95VD2HRE4HXN','{\"reason\": \"AI_TEST_R38_CLEANUP\", \"target_user_id\": 8}','2026-12-30 23:13:14'),(22,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KNS45G6CACBAFXFCFXXRG','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KNS93X8E62K22WWG33XVR\"}','2026-12-30 23:13:29'),(23,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KPRJCHSH31QP6KQGCVE42','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KPRQ3ZE89D2R5KGZ8KS65\"}','2026-12-30 23:14:02'),(24,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KPTZYYKJCFDJZ1959TMF1','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KPV4SFD6CGP9CMZHW40HR\"}','2026-12-30 23:14:04'),(25,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KQFYTEWK3WHDBKB09Z02T','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KQG3K2ZERP8EZ6F4KA9E7\"}','2026-12-30 23:14:26'),(26,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KQHGRCA1R510GKQ2THNWG','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KQHNZ65Z8T2AZ751B8YT2\"}','2026-12-30 23:14:27'),(27,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KRPK6NAE9T9CC672KRCFQ','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KRPR91YCT6C27Z0MR8YFA\"}','2026-12-30 23:15:05'),(28,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KRRBYZ1DQSR2J1551TEAF','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KRRHABY5GR67A0BCX7SV9\"}','2026-12-30 23:15:07'),(29,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KS5Y96KQJ02TC6R0GZVQC','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KS639DK0HJSK03S9ED66Q\"}','2026-12-30 23:15:21'),(30,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KSPGFV7F0C2RJCMMSMA6X','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KSPNAHR275PNRJBSH6E89\"}','2026-12-30 23:15:38'),(31,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KTZP4BNVR396K0TZEQH45','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KTZV6026DVAREHY8YN46Q\"}','2026-12-30 23:16:20'),(32,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KW9RZ37S2Z7440GCBVB9E','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KW9XR0BB2JK1JP53PGD0D\"}','2026-12-30 23:17:03'),(33,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KWBHPVBJMN1MSKFX4A7ZR','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KWBPKXNH3MXJNTWP1YFYQ\"}','2026-12-30 23:17:05'),(34,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KWNPQP99B0VQM76P8A97W','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KWNVRGRB63F17TZ9JYQVX\"}','2026-12-30 23:17:15'),(35,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KY2TY6AFTYZ41AG79KMF2','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KY303KYRGTRA8ZD21Y42J\"}','2026-12-30 23:18:02'),(36,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KYAG6J76857YZH961MRFR','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KYAN4YCA6NFHQHRSSACGX\"}','2026-12-30 23:18:09'),(37,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KYKDMVW1N2QJJZ6CP1D74','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KYKJK9T4D5H5SZYA0YTF0\"}','2026-12-30 23:18:18'),(38,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KYPF09PPCN1DFRTVB4WJY','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KYPM6KPCJ4R3W7Z0R01NM\"}','2026-12-30 23:18:22'),(39,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4KZ2613X04A3KMR2A4DHWR','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4KZ2AXSA4GRC127AEYJFBW\"}','2026-12-30 23:18:34'),(40,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M0SYWMD6NTJW7M08ZDY7N','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M0T3TV36HF6WCSSFQ2GY6\"}','2026-12-30 23:19:31'),(41,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M0X28DF4FDB26H0GM42FT','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M0X731V0A0Y9BXV4FT8R8\"}','2026-12-30 23:19:34'),(42,3,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M0ZWCC4RGPDJV20QHEVZM','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M101DTRTBPZPTM28JAHZZ\"}','2026-12-30 23:19:37'),(43,4,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M128ZMS1CWK1CY26F2CZP','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M12E4WV0RGV36EGDDBNXF\"}','2026-12-30 23:19:39'),(44,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M1TDZXNVZMH82JEK18D3C','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M1TK7WEB4FNP9Z4VHDAR2\"}','2026-12-30 23:20:04'),(45,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M307Q49K6VCN4K9YRW1T2','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M30CYNYST2NFM0VRY70FM\"}','2026-12-30 23:20:43'),(46,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M31TQQCJASMX11A9HEC0M','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M31ZF0VEVMK5TWBKJ10AK\"}','2026-12-30 23:20:44'),(47,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M3HRMMG956PVCSCFR2HGW','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M3HX7G3EY25RBBJZZZXTF\"}','2026-12-30 23:21:01'),(48,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M3KKG6NW3E75D0WD9K64A','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M3KRS42DCXTY9FPPNXRG9\"}','2026-12-30 23:21:03'),(49,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M40WECKZRV1XEMZQT9JHX','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M411K4YCDN587BRR1DN39\"}','2026-12-30 23:21:16'),(50,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M54MQ2CD2WZSCP5AXCZ3H','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M54SZF8DJ9E197RYSXCWT\"}','2026-12-30 23:21:53'),(51,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M56BXT9D9S0AAP6CZ42S7','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M56GT9QQN1GY93A3CCDDZ\"}','2026-12-30 23:21:55'),(52,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M5GWVAADFXYBFQQPGRZ7R','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M5H1W86C9KSGT4NQNQATP\"}','2026-12-30 23:22:05'),(53,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M5M5GDM7YZHNGNBE3W9F1','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M5MAD6WC719DZNEMMG3TF\"}','2026-12-30 23:22:09'),(54,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M64DVR1TFBWFVDPRWBE0A','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M64K42JX7QGSZ5GDVWNJ5\"}','2026-12-30 23:22:25'),(55,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M79MWQKKHT0TEXC1MS148','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M79T3S33G68E2SWEW07S0\"}','2026-12-30 23:23:03'),(56,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M7QYQ4J1T8GWP7PF4ECTS','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M7R3QAG41X806JFEPD9EX\"}','2026-12-30 23:23:18'),(57,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4M7SVN0GMNMTND0PGKVK12','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4M7T0Y4VKAB2S2Q7VARAGZ\"}','2026-12-30 23:23:20'),(58,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MEN5KRAVTZK9S1WR60CNX','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MENAZ2VS3PRHFCNPM5HTE\"}','2026-12-30 23:27:05'),(59,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MG13THR6MVMH2G6H1X0Z4','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MG18RGGYE8CJFB8A7QRMK\"}','2026-12-30 23:27:50'),(60,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MHJZHR5HPXR1KGBD75ZJQ','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MHK4FZG2H4CBHW79ZW2EC\"}','2026-12-30 23:28:41'),(61,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MHWBJ2WWMSQKV8KP0HDAM','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MHWGMWSC4SR5QNQP8JNAN\"}','2026-12-30 23:28:50'),(62,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MJ630BBCJC81H49FPXVAA','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MJ67NH1GGWBX0CESQ2SWY\"}','2026-12-30 23:29:00'),(63,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MK08ZXQ71JVJSK311G6HC','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MK0DYTQS8DDMTX0H2208Y\"}','2026-12-30 23:29:27'),(64,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MKC106WPV32NAABQ2GWK6','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MKC5ZG8Z7W17ZRAR2AW5E\"}','2026-12-30 23:29:39'),(65,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MKVJD53EPQMW1KWBBWHM7','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MKVQ934H5NKA9DKBMHFXR\"}','2026-12-30 23:29:55'),(66,8,'login.failure','FAILURE','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MKXCQNQP1KXY0D3HRHGEC','{\"reason\": \"BAD_CREDENTIALS\"}','2026-12-30 23:29:57'),(67,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MNNRTBXM133EH38CNT821','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MNNYAYQK8VA9ZMWRX58KZ\"}','2026-12-30 23:30:55'),(68,8,'login.failure','FAILURE','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MNQJ3DE8CDH2JVSDWKWWP','{\"reason\": \"BAD_CREDENTIALS\"}','2026-12-30 23:30:56'),(69,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36','01MB4MQ8P99770CWNB91PBXX5Y','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MQ8VG316V4WM5RE42HZ2R\"}','2026-12-30 23:31:47'),(70,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MTFAPH476DC2P3DWB1Z9H','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MTFFP6CW146JSF09KGTX6\"}','2026-12-30 23:33:32'),(71,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MTJ1KS8B5V71V2A8HXPAS','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MTJ6V0JHTZ2S0PM5KBTTG\"}','2026-12-30 23:33:35'),(72,3,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MTMC4DDBX11206291DBJE','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MTMH6KSNWRZ8GZ99BPN1Y\"}','2026-12-30 23:33:37'),(73,4,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MTP2SJPJHHE22H6KPEM9P','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MTP7J233SQP6SASDEATM5\"}','2026-12-30 23:33:39'),(74,5,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4MTQ0FY6NHN14MHZ58PYY0','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4MTQ51RA4FGB3TR0V5XK1W\"}','2026-12-30 23:33:40'),(75,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4S0437AWN8SKCX5VWGN855','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4S04AJ2QSYCYFKAJQH7T9C\"}','2026-12-31 00:46:31'),(76,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4S1CJY726XQKQ19SP23CRX','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4S1CR8W1S4JM4MQTFP7CEQ\"}','2026-12-31 00:47:13'),(77,1,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4S1T4T7T5V62QPTRFM5TDM','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4S1T9TX72B1E1N6E7K7WD4\"}','2026-12-31 00:47:27'),(78,2,'login.succeeded','SUCCESS','192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36','01MB4S1X55J0RRP8BVZ58XR3Y5','{\"method\": \"PASSWORD\", \"session_id\": \"01MB4S1XAC91EVJXN4KTTWN29N\"}','2026-12-31 00:47:30');
/*!40000 ALTER TABLE `auth_events` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `authority_bindings`
--

DROP TABLE IF EXISTS `authority_bindings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `authority_bindings` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `principal_id` bigint unsigned NOT NULL,
  `capability_code` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `anchor_type` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `anchor_id` bigint unsigned DEFAULT NULL,
  `anchor_key` bigint unsigned NOT NULL DEFAULT '0',
  `field_profile` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `purpose_code` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,
  `valid_from` timestamp NOT NULL,
  `valid_to` timestamp NULL DEFAULT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_id` bigint unsigned DEFAULT NULL,
  `auth_version` bigint unsigned NOT NULL,
  `last_used_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL,
  `source_binding_key` varchar(26) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `valid_from_date` date DEFAULT NULL,
  `valid_to_date` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `authority_binding_source_unique` (`principal_id`,`capability_code`,`anchor_type`,`anchor_key`,`valid_from`,`auth_version`,`source_binding_key`),
  KEY `authority_bindings_principal_id_index` (`principal_id`),
  KEY `authority_bindings_valid_from_index` (`valid_from`),
  KEY `authority_bindings_valid_to_index` (`valid_to`),
  KEY `authority_bindings_last_used_at_index` (`last_used_at`),
  KEY `authority_binding_source_idx` (`source_binding_key`,`auth_version`)
) ENGINE=InnoDB AUTO_INCREMENT=252 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `authority_bindings`
--

LOCK TABLES `authority_bindings` WRITE;
/*!40000 ALTER TABLE `authority_bindings` DISABLE KEYS */;
INSERT INTO `authority_bindings` VALUES (1,1,'*','COMPANY',NULL,0,'P3_RESTRICTED','CLI_SUPER_ADMIN','2026-12-30 00:00:00','2027-01-29 00:00:00','CLI',NULL,1,NULL,'2026-12-30 22:54:50','',NULL,NULL),(2,1,'*','COMPANY',NULL,0,'P3_RESTRICTED','CLI_SUPER_ADMIN','2026-12-30 00:00:00','2027-01-29 00:00:00','CLI',NULL,2,NULL,'2026-12-30 22:54:50','',NULL,NULL),(3,1,'*','COMPANY',NULL,0,'P3_RESTRICTED','ROLE_SUPER_ADMIN','2026-12-30 00:00:00','2027-01-29 00:00:00','ROLE',2,2,NULL,'2026-12-30 22:54:50','01MB4JKM5CY8B36WQSEAGPFX3M',NULL,NULL),(4,1,'iam.audit.export','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(5,1,'iam.audit.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(6,1,'iam.binding.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(7,1,'iam.field.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(8,1,'iam.menu.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(9,1,'iam.page.bind-permission','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(10,1,'iam.page.create','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(11,1,'iam.page.delete','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(12,1,'iam.page.disable','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(13,1,'iam.page.publish','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(14,1,'iam.page.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(15,1,'iam.page.sync','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(16,1,'iam.page.update','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(17,1,'iam.permission.activate','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(18,1,'iam.permission.create','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(19,1,'iam.permission.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(20,1,'iam.permission.retire','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(21,1,'iam.permission.update','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(22,1,'iam.role.assign-users','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(23,1,'iam.role.authorize','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(24,1,'iam.role.copy','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(25,1,'iam.role.create','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(26,1,'iam.role.delete','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(27,1,'iam.role.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(28,1,'iam.role.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(29,1,'iam.role.update','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(30,1,'iam.scope.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(31,1,'iam.session.manage','SELF',NULL,0,'P0_PUBLIC','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(32,1,'iam.user.assign-roles','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(33,1,'iam.user.create','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(34,1,'iam.user.disable','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(35,1,'iam.user.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(36,1,'iam.user.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(37,1,'iam.user.reset-password','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(38,1,'iam.user.revoke-session','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(39,1,'iam.user.update','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(40,1,'platform.feature.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(41,1,'platform.import.job.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(42,1,'platform.settings.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(43,1,'system.dictionary.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(44,1,'system.parameter.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(45,1,'system.settings.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(46,1,'time.calendar.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,2,NULL,'2026-12-30 22:55:11','',NULL,NULL),(47,2,'benefit.import','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:11','',NULL,NULL),(48,2,'benefit.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:11','',NULL,NULL),(49,2,'benefit.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:11','',NULL,NULL),(50,2,'engagement.notice.export','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:11','',NULL,NULL),(51,2,'engagement.notice.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:11','',NULL,NULL),(52,2,'engagement.notice.publish','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:11','',NULL,NULL),(53,2,'engagement.notice.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:11','',NULL,NULL),(54,2,'iam.field.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(55,2,'iam.menu.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(56,2,'iam.permission.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(57,2,'iam.scope.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(58,2,'iam.session.manage','SELF',NULL,0,'P0_PUBLIC','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(59,2,'iam.user.assign-roles','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(60,2,'iam.user.create','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(61,2,'iam.user.disable','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(62,2,'iam.user.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(63,2,'iam.user.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(64,2,'iam.user.reset-password','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(65,2,'iam.user.revoke-session','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(66,2,'iam.user.update','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(67,2,'lifecycle.case.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(68,2,'lifecycle.checklist.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(69,2,'lifecycle.contract.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(70,2,'lifecycle.offboard.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(71,2,'lifecycle.onboarding.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(72,2,'lifecycle.probation.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(73,2,'lifecycle.rehire.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(74,2,'lifecycle.secondment.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(75,2,'lifecycle.terms.manage','COMPANY',NULL,0,'P3_RESTRICTED','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(76,2,'lifecycle.transfer.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(77,2,'notification.delivery.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(78,2,'notification.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(79,2,'notification.template.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(80,2,'org.position.export','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(81,2,'org.position.grade.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(82,2,'org.position.import','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(83,2,'org.position.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(84,2,'org.position.qualification.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(85,2,'org.position.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(86,2,'org.position.staff.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(87,2,'org.tree.read','COMPANY',NULL,0,'P0_PUBLIC','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(88,2,'org.unit.export','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(89,2,'org.unit.import','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(90,2,'org.unit.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(91,2,'org.unit.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(92,2,'people.assignment.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(93,2,'people.contract.amend','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(94,2,'people.contract.delete','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(95,2,'people.contract.export','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(96,2,'people.contract.import','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(97,2,'people.contract.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(98,2,'people.contract.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(99,2,'people.contract.restore','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(100,2,'people.contract.template.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(101,2,'people.contract.terminate','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(102,2,'people.document.download','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(103,2,'people.document.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(104,2,'people.employee.archive','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(105,2,'people.employee.export','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(106,2,'people.employee.import','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(107,2,'people.employee.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(108,2,'people.employee.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(109,2,'people.employee.restore','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(110,2,'performance.appeal.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(111,2,'performance.calibration.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(112,2,'performance.cycle.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(113,2,'performance.cycle.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(114,2,'performance.feedback.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(115,2,'performance.goal.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(116,2,'performance.indicator.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(117,2,'performance.report.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(118,2,'performance.result.publish','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(119,2,'performance.review.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(120,2,'performance.review.submit','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(121,2,'platform.import.job.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(122,2,'platform.settings.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(123,2,'recruitment.board.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(124,2,'recruitment.budget.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(125,2,'recruitment.candidate.convert','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(126,2,'recruitment.candidate.import','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(127,2,'recruitment.candidate.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(128,2,'recruitment.candidate.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(129,2,'recruitment.interview.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(130,2,'recruitment.offer.accept','COMPANY',NULL,0,'P3_RESTRICTED','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(131,2,'recruitment.offer.manage','COMPANY',NULL,0,'P3_RESTRICTED','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(132,2,'recruitment.requisition.export','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(133,2,'recruitment.requisition.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(134,2,'recruitment.requisition.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(135,2,'recruitment.talent-pool.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(136,2,'reporting.dashboard.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(137,2,'reporting.definition.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(138,2,'reporting.export','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(139,2,'reporting.export.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(140,2,'reporting.report.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(141,2,'reporting.subscription.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(142,2,'system.settings.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(143,2,'time.attendance.correct.request','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(144,2,'time.attendance.export','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(145,2,'time.attendance.import','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(146,2,'time.attendance.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(147,2,'time.attendance.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(148,2,'time.attendance.rule.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(149,2,'time.calendar.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(150,2,'time.calendar.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(151,2,'time.leave.admin','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(152,2,'time.leave.import','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(153,2,'time.leave.ledger.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(154,2,'time.leave.policy.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(155,2,'time.leave.policy.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(156,2,'time.leave.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:12','',NULL,NULL),(157,2,'time.leave.request.on-behalf','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(158,2,'time.leave.type.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(159,2,'time.overtime.confirm','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(160,2,'time.overtime.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(161,2,'time.overtime.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(162,2,'time.overtime.request','COMPANY',NULL,0,'P0_PUBLIC','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(163,2,'time.punch.import','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(164,2,'time.shift.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(165,2,'time.timeoff.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(166,2,'time.travel.approve','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(167,2,'time.travel.expense','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(168,2,'time.travel.expense.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(169,2,'time.travel.policy.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(170,2,'time.travel.policy.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(171,2,'time.travel.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(172,2,'time.travel.request','COMPANY',NULL,0,'P0_PUBLIC','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(173,2,'training.completion.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(174,2,'training.enrollment.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(175,2,'training.plan.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(176,2,'training.program.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(177,2,'training.program.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(178,2,'training.record.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(179,2,'training.report.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(180,2,'training.session.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(181,2,'workflow.case.create','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(182,2,'workflow.case.decide','CASE',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(183,2,'workflow.case.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(184,2,'workflow.template.manage','COMPANY',NULL,0,'P1_INTERNAL','DEMO_HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(185,3,'engagement.notice.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(186,3,'iam.session.manage','SELF',NULL,0,'P0_PUBLIC','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(187,3,'lifecycle.case.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(188,3,'lifecycle.probation.manage','MANAGED',NULL,0,'P2_SENSITIVE','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(189,3,'lifecycle.transfer.manage','MANAGED',NULL,0,'P2_SENSITIVE','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(190,3,'notification.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(191,3,'org.position.staff.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(192,3,'org.tree.read','MANAGED',NULL,0,'P0_PUBLIC','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(193,3,'people.employee.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(194,3,'performance.cycle.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(195,3,'performance.feedback.manage','MANAGED',NULL,0,'P2_SENSITIVE','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(196,3,'performance.goal.manage','MANAGED',NULL,0,'P2_SENSITIVE','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(197,3,'performance.review.manage','MANAGED',NULL,0,'P2_SENSITIVE','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(198,3,'performance.review.submit','MANAGED',NULL,0,'P2_SENSITIVE','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(199,3,'recruitment.evaluation.manage','MANAGED',NULL,0,'P2_SENSITIVE','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(200,3,'reporting.dashboard.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(201,3,'reporting.report.read','MANAGED',NULL,0,'P2_SENSITIVE','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(202,3,'time.attendance.correct.request','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(203,3,'time.attendance.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(204,3,'time.leave.ledger.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(205,3,'time.leave.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(206,3,'time.overtime.confirm','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(207,3,'time.overtime.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(208,3,'time.overtime.request','MANAGED',NULL,0,'P0_PUBLIC','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(209,3,'time.shift.schedule.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(210,3,'time.timeoff.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(211,3,'time.travel.approve','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(212,3,'time.travel.expense','MANAGED',NULL,0,'P2_SENSITIVE','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(213,3,'time.travel.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(214,3,'time.travel.request','MANAGED',NULL,0,'P0_PUBLIC','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(215,3,'training.feedback.manage','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(216,3,'training.report.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(217,3,'workflow.case.decide','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(218,3,'workflow.case.read','MANAGED',NULL,0,'P1_INTERNAL','DEMO_LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(219,5,'benefit.import','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(220,5,'iam.session.manage','SELF',NULL,0,'P0_PUBLIC','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(221,5,'notification.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(222,5,'payroll.compensation.import','COMPANY',NULL,0,'P3_RESTRICTED','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(223,5,'payroll.compensation.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(224,5,'payroll.compensation.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(225,5,'payroll.configuration.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(226,5,'payroll.parameters.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(227,5,'people.contract.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(228,5,'people.employee.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(229,5,'platform.import.job.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(230,5,'reporting.dashboard.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(231,5,'reporting.report.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(232,5,'time.overtime.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(233,5,'time.timeoff.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(234,6,'iam.session.manage','SELF',NULL,0,'P0_PUBLIC','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(235,6,'notification.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(236,6,'payroll.compensation.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(237,6,'payroll.configuration.publish','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(238,6,'payroll.parameters.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(239,6,'payroll.salary-adjustment.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(240,6,'people.employee.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(241,6,'reporting.dashboard.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(242,6,'reporting.report.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(243,7,'iam.session.manage','SELF',NULL,0,'P0_PUBLIC','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(244,7,'notification.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(245,7,'payroll.compensation.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(246,7,'payroll.configuration.publish','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(247,7,'payroll.parameters.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(248,7,'payroll.salary-adjustment.manage','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:13','',NULL,NULL),(249,7,'people.employee.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:14','',NULL,NULL),(250,7,'reporting.dashboard.read','COMPANY',NULL,0,'P1_INTERNAL','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:14','',NULL,NULL),(251,7,'reporting.report.read','COMPANY',NULL,0,'P2_SENSITIVE','DEMO_PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00','DEMO',NULL,1,NULL,'2026-12-30 22:55:14','',NULL,NULL);
/*!40000 ALTER TABLE `authority_bindings` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `benefit_enrollments`
--

DROP TABLE IF EXISTS `benefit_enrollments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `benefit_enrollments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `plan_id` bigint unsigned NOT NULL,
  `base_amount_cents` bigint unsigned NOT NULL,
  `effective_from` date NOT NULL,
  `effective_to` date DEFAULT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `benefit_enrollments_effective_version_unique` (`employment_id`,`plan_id`,`effective_from`,`version`),
  KEY `benefit_enrollments_employment_id_index` (`employment_id`),
  KEY `benefit_enrollments_plan_id_index` (`plan_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `benefit_enrollments`
--

LOCK TABLES `benefit_enrollments` WRITE;
/*!40000 ALTER TABLE `benefit_enrollments` DISABLE KEYS */;
/*!40000 ALTER TABLE `benefit_enrollments` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `benefit_plans`
--

DROP TABLE IF EXISTS `benefit_plans`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `benefit_plans` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employer_rate` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employee_rate` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `effective_from` date NOT NULL,
  `effective_to` date DEFAULT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `benefit_plans_code_version_unique` (`code`,`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `benefit_plans`
--

LOCK TABLES `benefit_plans` WRITE;
/*!40000 ALTER TABLE `benefit_plans` DISABLE KEYS */;
/*!40000 ALTER TABLE `benefit_plans` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `benefit_transactions`
--

DROP TABLE IF EXISTS `benefit_transactions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `benefit_transactions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `enrollment_id` bigint unsigned NOT NULL,
  `period` varchar(7) COLLATE utf8mb4_unicode_ci NOT NULL,
  `base_amount_cents` bigint unsigned NOT NULL,
  `employee_amount_cents` bigint unsigned NOT NULL,
  `employer_amount_cents` bigint unsigned NOT NULL,
  `total_amount_cents` bigint unsigned NOT NULL,
  `payroll_run_id` bigint unsigned DEFAULT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'RECORDED',
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(6) NOT NULL,
  `entry_type` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'RECORD',
  `reversal_of_id` bigint unsigned DEFAULT NULL,
  `reversed_by_id` bigint unsigned DEFAULT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `source_hash` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `benefit_transactions_entry_unique` (`enrollment_id`,`period`,`entry_type`),
  UNIQUE KEY `benefit_transactions_reversal_unique` (`reversal_of_id`),
  KEY `benefit_transactions_employment_id_index` (`employment_id`),
  KEY `benefit_transactions_enrollment_id_index` (`enrollment_id`),
  KEY `benefit_transactions_payroll_run_id_index` (`payroll_run_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `benefit_transactions`
--

LOCK TABLES `benefit_transactions` WRITE;
/*!40000 ALTER TABLE `benefit_transactions` DISABLE KEYS */;
/*!40000 ALTER TABLE `benefit_transactions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `break_glass_grants`
--

DROP TABLE IF EXISTS `break_glass_grants`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `break_glass_grants` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `requester_user_id` bigint unsigned NOT NULL,
  `approver_user_id` bigint unsigned NOT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `granted_at` timestamp NOT NULL,
  `expires_at` timestamp NOT NULL,
  `revoked_at` timestamp NULL DEFAULT NULL,
  `scope_json` json NOT NULL,
  `alert_sent_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `break_glass_grants_requester_user_id_index` (`requester_user_id`),
  KEY `break_glass_grants_approver_user_id_index` (`approver_user_id`),
  KEY `break_glass_grants_granted_at_index` (`granted_at`),
  KEY `break_glass_grants_expires_at_index` (`expires_at`),
  KEY `break_glass_grants_revoked_at_index` (`revoked_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `break_glass_grants`
--

LOCK TABLES `break_glass_grants` WRITE;
/*!40000 ALTER TABLE `break_glass_grants` DISABLE KEYS */;
/*!40000 ALTER TABLE `break_glass_grants` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `business_trip_records`
--

DROP TABLE IF EXISTS `business_trip_records`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `business_trip_records` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `from_date` date NOT NULL,
  `to_date` date NOT NULL,
  `destination` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `purpose` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `case_id` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `cancel_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `cancelled_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `business_trip_records_case_id_index` (`case_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `business_trip_records`
--

LOCK TABLES `business_trip_records` WRITE;
/*!40000 ALTER TABLE `business_trip_records` DISABLE KEYS */;
/*!40000 ALTER TABLE `business_trip_records` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `cache`
--

DROP TABLE IF EXISTS `cache`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `cache` (
  `key` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `value` mediumtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `expiration` bigint NOT NULL,
  PRIMARY KEY (`key`),
  KEY `cache_expiration_index` (`expiration`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `cache`
--

LOCK TABLES `cache` WRITE;
/*!40000 ALTER TABLE `cache` DISABLE KEYS */;
/*!40000 ALTER TABLE `cache` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `cache_locks`
--

DROP TABLE IF EXISTS `cache_locks`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `cache_locks` (
  `key` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `owner` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `expiration` bigint NOT NULL,
  PRIMARY KEY (`key`),
  KEY `cache_locks_expiration_index` (`expiration`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `cache_locks`
--

LOCK TABLES `cache_locks` WRITE;
/*!40000 ALTER TABLE `cache_locks` DISABLE KEYS */;
/*!40000 ALTER TABLE `cache_locks` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `candidate_applications`
--

DROP TABLE IF EXISTS `candidate_applications`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `candidate_applications` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `candidate_id` bigint unsigned NOT NULL,
  `requisition_id` bigint unsigned NOT NULL,
  `opening_id` bigint unsigned DEFAULT NULL,
  `stage` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'NEW',
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `source` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `candidate_application_unique` (`candidate_id`,`requisition_id`),
  KEY `candidate_application_stage_idx` (`requisition_id`,`stage`),
  KEY `candidate_applications_candidate_id_index` (`candidate_id`),
  KEY `candidate_applications_requisition_id_index` (`requisition_id`),
  KEY `candidate_applications_opening_id_index` (`opening_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `candidate_applications`
--

LOCK TABLES `candidate_applications` WRITE;
/*!40000 ALTER TABLE `candidate_applications` DISABLE KEYS */;
/*!40000 ALTER TABLE `candidate_applications` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `candidate_communications`
--

DROP TABLE IF EXISTS `candidate_communications`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `candidate_communications` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `candidate_id` bigint unsigned NOT NULL,
  `channel` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `direction` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `subject` varchar(200) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `body` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `consent_basis` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sent_at` timestamp NULL DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `candidate_communications_candidate_id_index` (`candidate_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `candidate_communications`
--

LOCK TABLES `candidate_communications` WRITE;
/*!40000 ALTER TABLE `candidate_communications` DISABLE KEYS */;
/*!40000 ALTER TABLE `candidate_communications` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `candidate_conversions`
--

DROP TABLE IF EXISTS `candidate_conversions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `candidate_conversions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `candidate_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `person_id` bigint unsigned NOT NULL,
  `offer_id` bigint unsigned NOT NULL,
  `org_unit_id` bigint unsigned NOT NULL,
  `employee_no` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'COMPLETED',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `onboarding_case_id` bigint unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `candidate_conversions_candidate_id_unique` (`candidate_id`),
  KEY `candidate_conversions_employment_id_index` (`employment_id`),
  KEY `candidate_conversions_person_id_index` (`person_id`),
  KEY `candidate_conversions_offer_id_index` (`offer_id`),
  KEY `candidate_conversions_org_unit_id_index` (`org_unit_id`),
  KEY `candidate_conversions_onboarding_case_id_index` (`onboarding_case_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `candidate_conversions`
--

LOCK TABLES `candidate_conversions` WRITE;
/*!40000 ALTER TABLE `candidate_conversions` DISABLE KEYS */;
/*!40000 ALTER TABLE `candidate_conversions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `candidate_evaluations`
--

DROP TABLE IF EXISTS `candidate_evaluations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `candidate_evaluations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `candidate_id` bigint unsigned NOT NULL,
  `interview_id` bigint unsigned DEFAULT NULL,
  `evaluator_user_id` bigint unsigned NOT NULL,
  `rating` tinyint unsigned NOT NULL,
  `recommendation` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `strengths` text COLLATE utf8mb4_unicode_ci,
  `concerns` text COLLATE utf8mb4_unicode_ci,
  `comments` text COLLATE utf8mb4_unicode_ci,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'RECORDED',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `candidate_evaluations_candidate_id_index` (`candidate_id`),
  KEY `candidate_evaluations_interview_id_index` (`interview_id`),
  KEY `candidate_evaluations_evaluator_user_id_index` (`evaluator_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `candidate_evaluations`
--

LOCK TABLES `candidate_evaluations` WRITE;
/*!40000 ALTER TABLE `candidate_evaluations` DISABLE KEYS */;
/*!40000 ALTER TABLE `candidate_evaluations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `candidate_imports`
--

DROP TABLE IF EXISTS `candidate_imports`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `candidate_imports` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `requisition_id` bigint unsigned DEFAULT NULL,
  `source` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MANUAL',
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'COMPLETED',
  `row_count` int unsigned NOT NULL,
  `accepted_count` int unsigned NOT NULL,
  `rejected_count` int unsigned NOT NULL,
  `rows_json` json NOT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `candidate_imports_requisition_id_index` (`requisition_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `candidate_imports`
--

LOCK TABLES `candidate_imports` WRITE;
/*!40000 ALTER TABLE `candidate_imports` DISABLE KEYS */;
/*!40000 ALTER TABLE `candidate_imports` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `candidates`
--

DROP TABLE IF EXISTS `candidates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `candidates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `display_name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `email` varchar(254) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mobile_ciphertext` text COLLATE utf8mb4_unicode_ci,
  `email_hash` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mobile_hash` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `source` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'NEW',
  `linked_person_id` bigint unsigned DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `candidates_email_hash_unique` (`email_hash`),
  UNIQUE KEY `candidates_mobile_hash_unique` (`mobile_hash`),
  KEY `candidates_linked_person_id_index` (`linked_person_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `candidates`
--

LOCK TABLES `candidates` WRITE;
/*!40000 ALTER TABLE `candidates` DISABLE KEYS */;
/*!40000 ALTER TABLE `candidates` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `capabilities`
--

DROP TABLE IF EXISTS `capabilities`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `capabilities` (
  `code` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `resource` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `actions_json` json NOT NULL,
  `anchor_types_json` json NOT NULL,
  `field_profile_max` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `risk` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sod_group` varchar(48) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `description` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `synced_at` timestamp NOT NULL,
  `name_zh` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `module_code` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `description_zh` text COLLATE utf8mb4_unicode_ci,
  `state` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `protected` tinyint(1) NOT NULL DEFAULT '0',
  `version` int unsigned NOT NULL DEFAULT '1',
  `registry_ref` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`code`),
  KEY `capabilities_module_code_index` (`module_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `capabilities`
--

LOCK TABLES `capabilities` WRITE;
/*!40000 ALTER TABLE `capabilities` DISABLE KEYS */;
INSERT INTO `capabilities` VALUES ('benefit.import','benefit_plan','[\"import\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','benefit_admin','Import benefit enrollment and statutory parameter movements through BenefitService.','2026-12-30 22:54:48','导入福利数据','福利管理','批量录入员工参保信息和法定缴费参数的变动。','ACTIVE',0,1,NULL),('benefit.manage','benefit_plan','[\"create\", \"update\", \"approve\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','critical','benefit_admin','Manage benefit plans, statutory bases and monthly enrollment movements.','2026-12-30 22:54:48','管理福利方案','福利管理','维护福利方案、法定缴费基数及员工每月参保变动。','ACTIVE',0,1,NULL),('benefit.read','benefit_plan','[\"read\"]','[\"SELF\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Read statutory base plans, benefit elections and benefit ledgers.','2026-12-30 22:54:48','读取福利方案','福利管理','查看员工参保选择、法定缴费基数方案及福利台账。','ACTIVE',0,1,NULL),('engagement.notice.export','notice','[\"export\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','notice_publish','Export notice read rates and acknowledgement details.','2026-12-30 22:54:48','导出公告','公告通知','下载公告阅读率和员工确认明细。','ACTIVE',0,1,NULL),('engagement.notice.manage','notice','[\"create\", \"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Manage engagement notices.','2026-12-30 22:54:48','管理公告','公告通知','维护公告内容及相关设置。','ACTIVE',0,1,NULL),('engagement.notice.publish','notice','[\"publish\", \"retract\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','notice_publish','Schedule, publish, pin or retract an approved notice.','2026-12-30 22:54:48','发布或撤回公告','公告通知','为通过审批的公告安排发布时间、立即发布、置顶或撤回。','ACTIVE',0,1,NULL),('engagement.notice.read','notice','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','low',NULL,'Read engagement notices.','2026-12-30 22:54:48','读取公告','公告通知','查看授权范围内可阅读的公司公告。','ACTIVE',0,1,NULL),('engagement.notification.read','notification','[\"read\"]','[\"SELF\"]','P1_INTERNAL','low',NULL,'Legacy route code for reading the caller own in-app notifications; same semantics as notification.read.','2026-12-30 22:54:48','读取通知','公告通知','通过旧版通知权限读取当前账号收到的站内通知。','ACTIVE',0,1,NULL),('iam.audit.export','auth_event','[\"export\"]','[\"COMPANY\"]','P2_SENSITIVE','high','identity_audit','Export authentication and authorization audit evidence.','2026-12-30 22:54:48','导出安全审计','IAM','导出登录、身份验证和授权变更等安全审计记录。','ACTIVE',1,1,'iam.audit.export'),('iam.audit.read','auth_event','[\"read\"]','[\"COMPANY\"]','P2_SENSITIVE','high','identity_audit','Read authentication and authorization audit evidence.','2026-12-30 22:54:48','读取安全审计','IAM','查看登录、身份验证和权限变更等安全审计记录。','ACTIVE',1,1,'iam.audit.read'),('iam.binding.manage','authority_binding','[\"read\", \"create\", \"delete\"]','[\"COMPANY\"]','P1_INTERNAL','critical','identity_governance','Manage authority bindings.','2026-12-30 22:54:48','管理授权绑定','IAM','设置谁在什么数据范围内拥有哪些权限，并维护授权的有效期。','ACTIVE',0,1,NULL),('iam.field.manage','field_policy','[\"create\", \"update\"]','[\"COMPANY\"]','P2_SENSITIVE','critical','identity_governance','Configure P0-P3 field visibility, masking and export policies.','2026-12-30 22:54:48','管理字段策略','IAM','配置哪些字段可以查看、哪些需要遮蔽，以及哪些可以导出。','ACTIVE',0,1,NULL),('iam.menu.manage','menu','[\"create\", \"update\", \"delete\", \"sort\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Manage the code-declared menu tree, ordering and enabled state.','2026-12-30 22:54:48','管理菜单','IAM','查看旧版菜单目录中的分组、顺序和启用状态，兼容原有菜单查询。','ACTIVE',0,1,NULL),('iam.page.bind-permission','iam_page','[\"bind\"]','[\"COMPANY\"]','P1_INTERNAL','critical','identity_governance','Bind a page or action to a compiled capability.','2026-12-30 22:54:48','绑定页面权限','IAM','为页面或操作关联系统已有的权限，供访问和执行时校验。','ACTIVE',1,1,'iam.page.bind-permission'),('iam.page.create','iam_page','[\"create\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Create a draft page from the compiled registry.','2026-12-30 22:54:48','创建页面','IAM','从系统登记的页面中选择入口并创建草稿。','ACTIVE',1,1,'iam.page.create'),('iam.page.delete','iam_page','[\"delete\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Retire a page from the published catalog.','2026-12-30 22:54:48','退役页面','IAM','将页面从可用目录中退役，保留原有记录。','ACTIVE',0,1,'iam.page.delete'),('iam.page.disable','iam_page','[\"disable\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Disable access to a published page.','2026-12-30 22:54:48','停用页面','IAM','暂停已发布页面的访问。','ACTIVE',0,1,'iam.page.disable'),('iam.page.publish','iam_page','[\"publish\"]','[\"COMPANY\"]','P1_INTERNAL','critical','identity_governance','Publish a draft page after compiled-resource validation.','2026-12-30 22:54:48','发布页面','IAM','校验草稿页面的配置，发布后供具备页面权限的账号访问。','ACTIVE',1,1,'iam.page.publish'),('iam.page.read','iam_page','[\"read\"]','[\"COMPANY\"]','P1_INTERNAL','medium','identity_governance','Read the published page and action catalog.','2026-12-30 22:54:48','读取页面目录','IAM','查看已发布的页面目录及各页面支持的操作。','ACTIVE',1,1,'iam.page.read'),('iam.page.sync','iam_page','[\"sync\"]','[\"COMPANY\"]','P1_INTERNAL','critical','identity_governance','Publish the compiled page and action catalog.','2026-12-30 22:54:48','同步页面目录','IAM','将当前系统版本自带的页面和操作同步到权限目录。','ACTIVE',1,1,'iam.page.sync'),('iam.page.update','iam_page','[\"update\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Update database-owned page presentation fields.','2026-12-30 22:54:48','更新页面','IAM','修改页面在管理端显示的名称、图标、顺序等信息。','ACTIVE',1,1,'iam.page.update'),('iam.permission.activate','permission_resource','[\"activate\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Activate a previously retired permission resource.','2026-12-30 22:54:48','启用权限资源','IAM','校验权限对应的功能后，将权限资源启用。','ACTIVE',1,1,'iam.permission.activate'),('iam.permission.create','permission_resource','[\"create\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Register a permission resource from the compiled whitelist.','2026-12-30 22:54:48','创建权限资源','IAM','从系统允许的权限清单中登记一项权限资源。','ACTIVE',1,1,'iam.permission.create'),('iam.permission.read','permission_resource','[\"read\"]','[\"COMPANY\"]','P1_INTERNAL','medium','identity_governance','Read permission resources and detect role/page coverage gaps.','2026-12-30 22:54:48','读取权限目录','IAM','查看已有权限、关联的页面和操作，并检查角色授权是否覆盖所需入口。','ACTIVE',1,1,'iam.permission.read'),('iam.permission.retire','permission_resource','[\"retire\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Retire a permission resource without deleting history.','2026-12-30 22:54:48','退役权限资源','IAM','停用权限资源并保留原有授权和审计历史。','ACTIVE',1,1,'iam.permission.retire'),('iam.permission.update','permission_resource','[\"update\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Update permission resource presentation metadata.','2026-12-30 22:54:48','更新权限资源','IAM','修改权限目录里供管理员阅读的名称、说明和模块归类。','ACTIVE',1,1,'iam.permission.update'),('iam.role.assign-users','role','[\"assign\"]','[\"COMPANY\"]','P2_SENSITIVE','critical','identity_governance','Assign and revoke role bindings for users.','2026-12-30 22:54:48','分配角色用户','IAM','为选定用户分配该角色，或收回已分配的角色。','ACTIVE',1,1,'iam.role.assign-users'),('iam.role.authorize','role','[\"authorize\"]','[\"COMPANY\"]','P2_SENSITIVE','critical','identity_governance','Replace a role page, action, scope and field authorization atomically.','2026-12-30 22:54:48','角色授权','IAM','统一保存角色的页面访问、可执行操作、数据范围和可见字段设置。','ACTIVE',1,1,'iam.role.authorize'),('iam.role.copy','role','[\"copy\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Copy an ordinary role into a new editable role.','2026-12-30 22:54:48','复制角色','IAM','以现有普通角色为基础创建一个可编辑的新角色。','ACTIVE',0,1,'iam.role.copy'),('iam.role.create','role','[\"create\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Create an ordinary editable role.','2026-12-30 22:54:48','创建角色','IAM','新增可由管理员维护的普通角色。','ACTIVE',0,1,'iam.role.create'),('iam.role.delete','role','[\"delete\"]','[\"COMPANY\"]','P1_INTERNAL','critical','identity_governance','Retire an unassigned ordinary role.','2026-12-30 22:54:48','退役角色','IAM','停用尚未分配给用户的普通角色，并保留历史记录。','ACTIVE',0,1,'iam.role.delete'),('iam.role.manage','role','[\"read\", \"create\", \"update\"]','[\"COMPANY\"]','P1_INTERNAL','critical','identity_governance','Manage role assignments and templates.','2026-12-30 22:54:48','管理角色','IAM','旧版角色管理权限，用于兼容角色维护和授权接口。','ACTIVE',0,1,NULL),('iam.role.read','role','[\"read\"]','[\"COMPANY\"]','P1_INTERNAL','medium','identity_governance','Read roles and their explicit authority grants.','2026-12-30 22:54:48','读取角色','IAM','查看角色资料，以及明确授予角色的页面、操作和数据访问范围。','ACTIVE',1,1,'iam.role.read'),('iam.role.update','role','[\"update\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Update an ordinary editable role.','2026-12-30 22:54:48','更新角色','IAM','修改普通角色的名称和说明等资料。','ACTIVE',0,1,'iam.role.update'),('iam.scope.manage','data_scope','[\"create\", \"update\", \"delete\"]','[\"COMPANY\"]','P2_SENSITIVE','critical','identity_governance','Configure whitelisted data scopes and preview their membership.','2026-12-30 22:54:48','管理数据范围','IAM','配置系统支持的数据范围，并预览授权后可访问的数据。','ACTIVE',0,1,NULL),('iam.session.manage','session','[\"read\", \"revoke\"]','[\"SELF\"]','P0_PUBLIC','low',NULL,'Intrinsic self-service access to the caller own session; cannot be delegated.','2026-12-30 22:54:48','管理本人会话','IAM','管理当前账号的密码、登录会话和多因素认证，仅限账号本人使用。','ACTIVE',0,1,'iam.session.manage'),('iam.user.assign-roles','user','[\"assign-roles\"]','[\"COMPANY\"]','P2_SENSITIVE','critical','identity_governance','Assign roles to an IAM user in one transaction.','2026-12-30 22:54:48','分配用户角色','IAM','为指定账号统一保存允许分配的角色。','ACTIVE',1,1,'iam.user.assign-roles'),('iam.user.create','user','[\"create\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Create an IAM user account explicitly.','2026-12-30 22:54:48','创建用户','IAM','为需要登录管理端的人员单独开设账号。','ACTIVE',0,1,'iam.user.create'),('iam.user.disable','user','[\"disable\"]','[\"COMPANY\"]','P1_INTERNAL','critical','identity_governance','Disable an IAM user account while preserving history.','2026-12-30 22:54:48','停用用户','IAM','停止指定账号登录，并保留账号及操作历史。','ACTIVE',0,1,'iam.user.disable'),('iam.user.manage','user','[\"create\", \"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','critical','identity_governance','Create and update user accounts.','2026-12-30 22:54:48','管理用户账号','IAM','旧版账号维护权限，涵盖创建账号和修改账号资料。','ACTIVE',0,1,NULL),('iam.user.read','user','[\"read\"]','[\"SELF\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','identity_governance','Read user accounts within an anchor.','2026-12-30 22:54:48','读取用户账号','IAM','查看授权范围内的登录账号及账号状态。','ACTIVE',1,1,'iam.user.read'),('iam.user.reset-password','user','[\"reset-password\"]','[\"COMPANY\"]','P1_INTERNAL','critical','identity_governance','Reset an IAM user password through the audited management flow.','2026-12-30 22:54:48','重置用户密码','IAM','通过有审计记录的管理流程重置指定账号的密码。','ACTIVE',0,1,'iam.user.reset-password'),('iam.user.revoke-session','user','[\"revoke-session\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Revoke an IAM user session.','2026-12-30 22:54:48','撤销用户会话','IAM','结束指定账号的登录会话，使该会话失效。','ACTIVE',0,1,'iam.user.revoke-session'),('iam.user.update','user','[\"update\"]','[\"COMPANY\"]','P1_INTERNAL','high','identity_governance','Update an IAM user account.','2026-12-30 22:54:48','更新用户','IAM','修改现有登录账号的基本资料。','ACTIVE',0,1,'iam.user.update'),('lifecycle.case.read','lifecycle_case','[\"read\"]','[\"SELF\", \"MANAGED\", \"CASE\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read lifecycle cases and onboarding checklists.','2026-12-30 22:54:48','读取人事异动事项','人事异动','查看人事异动事项的办理进度和入职任务清单。','ACTIVE',0,1,NULL),('lifecycle.checklist.manage','lifecycle_task','[\"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Complete or waive onboarding/offboarding checklist tasks.','2026-12-30 22:54:48','更新异动清单','人事异动','将入职或离职清单中的任务标记为已完成或豁免。','ACTIVE',0,1,NULL),('lifecycle.contract.manage','contract','[\"renew\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','lifecycle_people','Renew or change employment contracts.','2026-12-30 22:54:48','办理合同续签','人事异动','发起劳动合同续签或合同条款变更。','ACTIVE',0,1,NULL),('lifecycle.offboard.manage','employment','[\"terminate\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','critical','lifecycle_people','Start offboarding cases with access revocation.','2026-12-30 22:54:48','办理离职','人事异动','发起员工离职办理事项，离职生效时按流程收回访问权限。','ACTIVE',0,1,NULL),('lifecycle.onboarding.manage','lifecycle_case','[\"create\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','lifecycle_people','Start onboarding cases.','2026-12-30 22:54:48','办理入职','人事异动','发起员工入职办理事项，跟进所需的入职手续。','ACTIVE',0,1,NULL),('lifecycle.probation.manage','employment','[\"confirm\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','lifecycle_people','Confirm probation cases.','2026-12-30 22:54:48','办理试用期转正','人事异动','办理员工试用期结束后的转正确认。','ACTIVE',0,1,NULL),('lifecycle.rehire.manage','employment','[\"rehire\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','lifecycle_people','Rehire a former employee as a new employment.','2026-12-30 22:54:48','办理返聘','人事异动','为离职后返聘的员工建立新的任职记录。','ACTIVE',0,1,NULL),('lifecycle.secondment.manage','secondment','[\"create\", \"update\", \"terminate\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','lifecycle_people','Start, extend and end temporary secondment arrangements.','2026-12-30 22:54:48','管理借调','人事异动','为员工办理临时借调、延期或结束借调。','ACTIVE',0,1,NULL),('lifecycle.terms.manage','employment_terms','[\"version\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P3_RESTRICTED','critical','lifecycle_people','Request salary and terms changes.','2026-12-30 22:54:48','管理雇佣条款版本','人事异动','发起员工薪资或其他雇佣条款的变更申请。','ACTIVE',0,1,NULL),('lifecycle.transfer.manage','employment','[\"transfer\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','lifecycle_people','Request assignment changes and transfers.','2026-12-30 22:54:48','办理调动','人事异动','发起员工调动或任职调整申请，记录拟变更的组织和岗位。','ACTIVE',0,1,NULL),('notification.delivery.manage','notification_delivery','[\"retry\", \"read\"]','[\"COMPANY\"]','P1_INTERNAL','high','notification_admin','Read delivery attempts and retry failed notifications.','2026-12-30 22:54:48','查看及重试通知发送','通知管理','查看通知的发送记录，并重新发送失败的通知。','ACTIVE',0,1,NULL),('notification.read','notification','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','low',NULL,'Read in-app notifications and delivery status.','2026-12-30 22:54:48','读取通知','通知管理','查看站内通知和通知的送达状态。','ACTIVE',0,1,NULL),('notification.template.manage','notification_template','[\"create\", \"update\"]','[\"COMPANY\"]','P1_INTERNAL','high','notification_admin','Version notification templates and their variables.','2026-12-30 22:54:48','管理通知模板','通知管理','维护通知消息的模板版本和可替换内容。','ACTIVE',0,1,NULL),('org.position.export','position','[\"export\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium','org_export','Export positions and headcount within the caller anchor.','2026-12-30 22:54:48','导出岗位','组织架构','下载授权范围内的岗位及其编制数据。','ACTIVE',0,1,NULL),('org.position.grade.manage','position_grade','[\"create\", \"update\"]','[\"COMPANY\"]','P1_INTERNAL','medium','org_position','Maintain the job-grade catalogue used by positions and compensation bands.','2026-12-30 22:54:48','管理岗位等级','组织架构','维护供岗位和薪酬区间使用的岗位等级目录。','ACTIVE',0,1,NULL),('org.position.import','position','[\"import\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','org_position','Import positions and grades through the owning Organization commands.','2026-12-30 22:54:48','导入岗位','组织架构','按组织管理的校验规则批量录入岗位及其等级。','ACTIVE',0,1,NULL),('org.position.manage','position','[\"create\", \"update\", \"delete\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','org_position','Create, version and disable positions and their headcount limits.','2026-12-30 22:54:48','管理岗位','组织架构','新增岗位、维护岗位版本和编制上限，或停用岗位。','ACTIVE',0,1,NULL),('org.position.qualification.manage','position_qualification','[\"create\", \"update\", \"delete\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium','org_position','Version and retire position qualification requirements.','2026-12-30 22:54:48','管理岗位任职资格','组织架构','修订或停用岗位的任职资格要求，保留原有版本。','ACTIVE',0,1,NULL),('org.position.read','position','[\"read\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read position catalogues, grades and headcount occupancy.','2026-12-30 22:54:48','读取岗位','组织架构','查看岗位目录、岗位等级和编制占用情况。','ACTIVE',0,1,NULL),('org.position.staff.read','position_assignment','[\"read\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','low',NULL,'Read current incumbents of a position within the caller anchor.','2026-12-30 22:54:48','读取岗位人员','组织架构','查看授权范围内当前担任指定岗位的人员。','ACTIVE',0,1,NULL),('org.tree.read','org_tree','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P0_PUBLIC','low',NULL,'Read the organization tree.','2026-12-30 22:54:48','读取组织树','组织架构','按层级查看公司、部门等组织单元的关系。','ACTIVE',0,1,NULL),('org.unit.export','org_unit','[\"export\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium','org_export','Export the organization structure with a field whitelist.','2026-12-30 22:54:48','导出组织单元','组织架构','按允许导出的字段下载组织架构和组织单元资料。','ACTIVE',0,1,NULL),('org.unit.import','org_unit','[\"import\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','org_position','Import the organization tree with topological parent validation.','2026-12-30 22:54:48','导入组织单元','组织架构','批量导入组织单元，并校验各单元引用的上级组织。','ACTIVE',0,1,NULL),('org.unit.manage','org_unit','[\"create\", \"update\", \"delete\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high',NULL,'Manage organization units.','2026-12-30 22:54:48','管理组织单元','组织架构','维护组织单元的基础资料和上下级关系。','ACTIVE',0,1,NULL),('org.unit.read','org_unit','[\"read\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read organization units.','2026-12-30 22:54:48','读取组织单元','组织架构','查看授权范围内的组织单元及其基本资料。','ACTIVE',0,1,NULL),('payroll.compensation.import','employee_compensation','[\"import\"]','[\"COMPANY\"]','P3_RESTRICTED','critical','payroll_parameters','Import effective-dated compensation versions; never imports a published payroll result.','2026-12-30 22:54:48','导入员工薪酬','薪资管理','批量录入带生效日期的员工薪酬方案，导入范围为薪酬基础资料。','ACTIVE',0,1,NULL),('payroll.compensation.manage','employee_compensation','[\"create\", \"update\"]','[\"COMPANY\"]','P2_SENSITIVE','critical','payroll_parameters','Create effective-dated compensation versions in integer minor units.','2026-12-30 22:54:48','管理员工薪酬','薪资管理','为员工录入按指定日期生效的薪酬方案版本。','ACTIVE',0,1,NULL),('payroll.compensation.read','employee_compensation','[\"read\"]','[\"SELF\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Read effective-dated compensation plans; P3 amounts stay masked and audited.','2026-12-30 22:54:48','读取员工薪酬','薪资管理','查看员工薪酬方案及其生效日期，受限金额按字段规则遮蔽并记录审计。','ACTIVE',0,1,NULL),('payroll.configuration.manage','payroll_configuration','[\"create\", \"update\", \"retire\"]','[\"COMPANY\"]','P2_SENSITIVE','critical',NULL,'Create, version and retire payroll configuration.','2026-12-30 22:54:48','管理薪资配置','薪资管理','创建、追加版本并停用公司的薪资项目、方案和规则配置。','ACTIVE',0,1,NULL),('payroll.configuration.publish','payroll_configuration','[\"publish\"]','[\"COMPANY\"]','P2_SENSITIVE','critical',NULL,'Publish validated payroll rule versions.','2026-12-30 22:54:48','发布薪资配置','薪资管理','发布已校验的公司薪资规则版本。','ACTIVE',0,1,NULL),('payroll.export','payroll_run','[\"export\"]','[\"PAYROLL_RUN\", \"COMPANY\"]','P3_RESTRICTED','critical','payroll_publish','Export payroll data with an explicit export capability.','2026-12-30 22:54:48','导出薪资批次','薪资管理','按授权范围下载薪资批次的发放或申报数据。','ACTIVE',0,1,NULL),('payroll.parameters.manage','payroll_parameter','[\"create\", \"approve\"]','[\"COMPANY\"]','P2_SENSITIVE','critical','payroll_parameters','Create approved statutory parameter versions with evidence.','2026-12-30 22:54:48','管理薪资参数','薪资管理','录入已获批准的法定计薪参数版本，并记录政策依据。','ACTIVE',0,1,NULL),('payroll.parameters.read','payroll_parameter','[\"read\"]','[\"COMPANY\"]','P2_SENSITIVE','high','payroll_parameters','Read effective-dated statutory parameters and evidence.','2026-12-30 22:54:48','读取薪资参数','薪资管理','查看法定计薪参数的适用期间、数值和依据。','ACTIVE',0,1,NULL),('payroll.payslip.read','payslip','[\"read\"]','[\"SELF\", \"PAYROLL_RUN\", \"COMPANY\"]','P3_RESTRICTED','high','payroll_prepare','Read payslips; SELF resolves to the caller employment.','2026-12-30 22:54:48','读取工资单','薪资管理','通过管理端查看授权薪资批次中的员工工资单。','ACTIVE',0,1,NULL),('payroll.payslip.read.self','payslip','[\"read\"]','[\"SELF\"]','P3_RESTRICTED','medium',NULL,'Read own payslips.','2026-12-30 22:54:48','读取本人历史工资单','薪资管理','通过历史查询接口查看本人已发布的工资单。','ACTIVE',0,1,NULL),('payroll.report.read','payroll_run','[\"read\", \"report\"]','[\"COMPANY\"]','P2_SENSITIVE','high',NULL,'Read aggregate payroll reports for the company.','2026-12-30 22:54:48','读取薪资报表','薪资管理','查看公司的薪资汇总报表。','ACTIVE',0,1,NULL),('payroll.run.approve','payroll_run','[\"approve\"]','[\"PAYROLL_RUN\", \"COMPANY\"]','P2_SENSITIVE','critical','payroll_approve','Approve reviewed payroll runs.','2026-12-30 22:54:48','审批薪资批次','薪资管理','对已复核的薪资批次作出审批决定。','ACTIVE',0,1,NULL),('payroll.run.close','payroll_run','[\"close\"]','[\"PAYROLL_RUN\", \"COMPANY\"]','P2_SENSITIVE','critical','payroll_publish','Mark a published run paid and close it.','2026-12-30 22:54:48','关闭薪资批次','薪资管理','确认已发布批次完成发放，并关闭该批次。','ACTIVE',0,1,NULL),('payroll.run.correct','payroll_run','[\"create\", \"correct\"]','[\"PAYROLL_RUN\", \"COMPANY\"]','P2_SENSITIVE','critical','payroll_approve','Create correction runs referencing a published original.','2026-12-30 22:54:48','更正薪资批次','薪资管理','引用原已发布批次创建一个更正批次，保留原结果供追溯。','ACTIVE',0,1,NULL),('payroll.run.prepare','payroll_run','[\"prepare\"]','[\"PAYROLL_RUN\", \"COMPANY\"]','P2_SENSITIVE','critical','payroll_prepare','Prepare payroll runs and inputs.','2026-12-30 22:54:48','准备薪资批次','薪资管理','创建待处理的薪资批次并准备计薪所需的数据。','ACTIVE',0,1,NULL),('payroll.run.publish','payroll_run','[\"publish\"]','[\"PAYROLL_RUN\", \"COMPANY\"]','P2_SENSITIVE','critical','payroll_publish','Publish approved payroll runs.','2026-12-30 22:54:48','发布薪资批次','薪资管理','将已审批的薪资结果正式发布。','ACTIVE',0,1,NULL),('payroll.run.read','payroll_run','[\"read\"]','[\"PAYROLL_RUN\", \"COMPANY\"]','P2_SENSITIVE','high','payroll_prepare','Read payroll run metadata and inputs.','2026-12-30 22:54:48','读取薪资批次','薪资管理','查看薪资批次的期间、状态和计算所用的输入资料。','ACTIVE',0,1,NULL),('payroll.run.reopen','payroll_run','[\"reopen\"]','[\"PAYROLL_RUN\", \"COMPANY\"]','P2_SENSITIVE','critical','payroll_approve','Reopen a pre-publication run with dual approval.','2026-12-30 22:54:48','重开薪资批次','薪资管理','经双人审批后重新打开尚未发布的薪资批次。','ACTIVE',0,1,NULL),('payroll.run.review','payroll_run','[\"review\"]','[\"PAYROLL_RUN\", \"COMPANY\"]','P2_SENSITIVE','critical','payroll_review','Review calculated payroll runs.','2026-12-30 22:54:48','复核薪资批次','薪资管理','核对已计算的薪资批次及其结果。','ACTIVE',0,1,NULL),('payroll.salary-adjustment.manage','salary_adjustment','[\"create\", \"approve\"]','[\"COMPANY\"]','P2_SENSITIVE','critical','payroll_approve','Record salary adjustments backed by an approved workflow case.','2026-12-30 22:54:48','管理调薪','薪资管理','根据已批准的审批事项登记员工薪资调整。','ACTIVE',0,1,NULL),('people.assignment.manage','assignment','[\"create\", \"update\", \"end\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high',NULL,'Manage effective-dated assignments.','2026-12-30 22:54:48','管理任职关系','员工档案','登记员工在组织中的任职和岗位关系，并设置生效日期。','ACTIVE',0,1,NULL),('people.contract.amend','contract','[\"amend\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','people_manage','Append an effective-dated contract amendment without rewriting history.','2026-12-30 22:54:48','变更劳动合同','员工档案','追加有生效日期的合同变更，保留原条款及其历史。','ACTIVE',0,1,NULL),('people.contract.delete','contract','[\"delete\"]','[\"COMPANY\"]','P2_SENSITIVE','high','people_contract','Soft-delete a labour contract while preserving its version history.','2026-12-30 22:54:48','删除劳动合同','员工档案','将劳动合同标记为删除，同时保留历史版本。','ACTIVE',0,1,NULL),('people.contract.export','contract','[\"export\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','people_export','Export contract metadata subject to P2/P3 field policy constraints.','2026-12-30 22:54:48','导出劳动合同','员工档案','按字段访问策略下载劳动合同的基本信息。','ACTIVE',0,1,NULL),('people.contract.import','contract','[\"import\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','people_contract','Import contract history with employment and effective-date matching.','2026-12-30 22:54:48','导入劳动合同','员工档案','批量录入劳动合同历史，并按任职记录和生效日期匹配合同。','ACTIVE',0,1,NULL),('people.contract.manage','contract','[\"create\", \"update\", \"terminate\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Manage employment contracts.','2026-12-30 22:54:48','管理劳动合同','员工档案','维护员工劳动合同的内容和版本资料。','ACTIVE',0,1,NULL),('people.contract.read','contract','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Read employment contracts.','2026-12-30 22:54:48','读取劳动合同','员工档案','查阅劳动合同及合同版本资料。','ACTIVE',0,1,NULL),('people.contract.restore','contract','[\"restore\"]','[\"COMPANY\"]','P2_SENSITIVE','high','people_contract','Restore a soft-deleted labour contract.','2026-12-30 22:54:48','恢复劳动合同','员工档案','恢复已标记删除的劳动合同，使其重新可用。','ACTIVE',0,1,NULL),('people.contract.template.manage','contract_template','[\"create\", \"update\", \"publish\"]','[\"COMPANY\"]','P1_INTERNAL','high','people_manage','Version and publish employment-contract templates.','2026-12-30 22:54:48','管理合同模板','员工档案','维护和发布劳动合同模板，保留历次模板版本。','ACTIVE',0,1,NULL),('people.contract.terminate','contract','[\"terminate\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','critical','people_manage','Terminate an employment contract with an effective date and reason.','2026-12-30 22:54:48','终止劳动合同','员工档案','按登记的生效日期和原因终止劳动合同。','ACTIVE',0,1,NULL),('people.document.download','document','[\"download\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','people_export','Download an employee document through a short-lived audited token.','2026-12-30 22:54:48','下载员工文档','员工档案','使用短时有效的凭证下载员工文档，下载会留下审计记录。','ACTIVE',0,1,NULL),('people.document.read','document','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'List employee documents and their signature state.','2026-12-30 22:54:48','读取员工文档','员工档案','列出员工文档，并查看各文档的签署状态。','ACTIVE',0,1,NULL),('people.employee.archive','employee','[\"archive\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','people_employee','Archive an employee without deleting historical records.','2026-12-30 22:54:48','归档员工档案','员工档案','将员工档案移出在用档案，保留任职和业务历史。','ACTIVE',0,1,NULL),('people.employee.export','employee','[\"export\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','people_export','Export employee data with an explicit field whitelist and row cap.','2026-12-30 22:54:48','导出员工档案','员工档案','按允许导出的字段和条数上限下载员工资料。','ACTIVE',0,1,NULL),('people.employee.import','employee','[\"import\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','people_manage','Import employee master data through the owning People command; never creates IAM accounts.','2026-12-30 22:54:48','导入员工档案','员工档案','通过员工档案模板批量录入员工基础资料，登录账号由管理员另行开设。','ACTIVE',0,1,NULL),('people.employee.manage','employee','[\"create\", \"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','people_manage','Create and update employee records.','2026-12-30 22:54:48','管理员工档案','员工档案','建立员工档案并修改已有员工的基础资料。','ACTIVE',0,1,NULL),('people.employee.read','employee','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"CASE\", \"PAYROLL_RUN\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Read employee records; fields are projected per binding.','2026-12-30 22:54:48','读取员工档案','员工档案','查阅授权范围内的员工档案，显示授权允许查看的字段。','ACTIVE',0,1,NULL),('people.employee.restore','employee','[\"restore\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','people_employee','Restore an archived employee.','2026-12-30 22:54:48','恢复员工档案','员工档案','把已归档的员工档案恢复为可维护的状态。','ACTIVE',0,1,NULL),('performance.appeal.manage','performance_appeal','[\"create\"]','[\"SELF\", \"MANAGED\", \"COMPANY\"]','P2_SENSITIVE','medium',NULL,'Raise a performance appeal as a Workflow case.','2026-12-30 22:54:48','处理绩效申诉','绩效考核','就绩效评估结果发起申诉审批事项。','ACTIVE',0,1,NULL),('performance.calibration.manage','performance_calibration','[\"create\", \"update\", \"publish\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','performance_calibration','Run calibration sessions and publish calibrated performance ratings.','2026-12-30 22:54:48','管理绩效校准','绩效考核','组织绩效校准并发布校准后的评级。','ACTIVE',0,1,NULL),('performance.cycle.manage','performance_cycle','[\"create\", \"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Create performance cycles.','2026-12-30 22:54:48','管理绩效周期','绩效考核','创建绩效考核周期，确定本轮考核的时间范围。','ACTIVE',0,1,NULL),('performance.cycle.read','performance_cycle','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read performance cycles.','2026-12-30 22:54:48','读取绩效周期','绩效考核','查看各绩效周期的起止时间和当前状态。','ACTIVE',0,1,NULL),('performance.feedback.manage','performance_feedback','[\"create\", \"update\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','medium',NULL,'Record continuous performance feedback.','2026-12-30 22:54:48','管理绩效反馈','绩效考核','记录日常工作中的绩效反馈，供考核时参考。','ACTIVE',0,1,NULL),('performance.goal.manage','performance_goal','[\"create\", \"update\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','medium',NULL,'Set and update performance goals for a review.','2026-12-30 22:54:48','管理绩效目标','绩效考核','设置或更新绩效评估所使用的目标。','ACTIVE',0,1,NULL),('performance.indicator.manage','performance_indicator','[\"create\", \"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Maintain performance indicator catalogues.','2026-12-30 22:54:48','管理绩效指标','绩效考核','维护供绩效评估引用的考核指标目录。','ACTIVE',0,1,NULL),('performance.report.read','performance_cycle','[\"read\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read performance distribution, trend and department reports.','2026-12-30 22:54:48','读取绩效报表','绩效考核','查看绩效分布、历期趋势和各部门的汇总统计。','ACTIVE',0,1,NULL),('performance.result.publish','performance_cycle','[\"publish\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','performance_calibration','Publish calibrated performance results and freeze the cycle.','2026-12-30 22:54:48','发布绩效结果','绩效考核','发布校准后的绩效结果，并锁定本次考核周期。','ACTIVE',0,1,NULL),('performance.review.manage','performance_review','[\"create\", \"update\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Create performance reviews.','2026-12-30 22:54:48','管理绩效评估','绩效考核','为员工建立绩效评估记录。','ACTIVE',0,1,NULL),('performance.review.submit','performance_review','[\"submit\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Submit performance reviews.','2026-12-30 22:54:48','提交绩效评估','绩效考核','将已填写的绩效评估提交到后续考核流程。','ACTIVE',0,1,NULL),('platform.feature.manage','feature_flag','[\"read\", \"update\"]','[\"COMPANY\"]','P1_INTERNAL','high','system_config','Read and change platform feature flags for a legal entity.','2026-12-30 22:54:48','管理功能开关','平台管理','查看和调整公司启用的系统功能。','ACTIVE',0,1,NULL),('platform.import.job.manage','import_job','[\"create\", \"read\", \"validate\", \"commit\", \"retry\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','import_platform','Create, validate, execute and inspect a versioned import job through the shared import platform.','2026-12-30 22:54:48','管理导入任务','平台管理','上传导入文件、预览校验结果、提交导入并查看逐行处理结果。','ACTIVE',0,1,NULL),('platform.settings.read','system_setting','[\"read\"]','[\"COMPANY\"]','P1_INTERNAL','low',NULL,'Read dictionaries, global parameters, company profile and file classifications.','2026-12-30 22:54:48','读取系统设置','平台管理','查看数据字典、全局参数、公司资料和文件分类。','ACTIVE',0,1,NULL),('recruitment.board.read','recruitment_board','[\"read\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read the live recruitment funnel board and recruitment statistics.','2026-12-30 22:54:48','读取招聘看板','招聘管理','查看招聘各环节的人数、转化情况和实时统计。','ACTIVE',0,1,NULL),('recruitment.budget.read','recruitment_budget','[\"read\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read recruitment budget, committed offer cost and headcount gaps.','2026-12-30 22:54:48','读取招聘预算','招聘管理','查看招聘预算、已承诺的录用成本和编制缺口。','ACTIVE',0,1,NULL),('recruitment.candidate.convert','candidate','[\"convert\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','critical','recruitment_offer','Convert an accepted candidate into exactly one employment.','2026-12-30 22:54:48','办理候选人入职','招聘管理','把已接受录用的候选人转为员工，每名候选人只创建一条任职记录。','ACTIVE',0,1,NULL),('recruitment.candidate.import','candidate_import','[\"create\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Import candidate rows with validation results and a rejected-row report.','2026-12-30 22:54:48','导入候选人','招聘管理','批量导入候选人资料，查看逐行校验结果并下载未通过的记录。','ACTIVE',0,1,NULL),('recruitment.candidate.manage','candidate','[\"create\", \"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Create and update candidate records.','2026-12-30 22:54:48','管理候选人','招聘管理','新增候选人档案或更新已有候选人资料。','ACTIVE',0,1,NULL),('recruitment.candidate.read','candidate','[\"read\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Read candidate pipeline records with minimized PII.','2026-12-30 22:54:48','读取候选人','招聘管理','查看候选人的招聘进度和获准查看的个人资料。','ACTIVE',0,1,NULL),('recruitment.communication.manage','candidate_communication','[\"create\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','medium',NULL,'Log candidate communications for pipeline traceability.','2026-12-30 22:54:48','管理候选人沟通','招聘管理','登记与候选人的沟通内容，便于追溯招聘进展。','ACTIVE',0,1,NULL),('recruitment.evaluation.manage','candidate_evaluation','[\"create\", \"update\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','medium',NULL,'Record structured candidate evaluations.','2026-12-30 22:54:48','管理候选人评价','招聘管理','按规定的项目记录候选人评价。','ACTIVE',0,1,NULL),('recruitment.interview.manage','interview','[\"create\", \"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Schedule interviews and record feedback.','2026-12-30 22:54:48','管理面试','招聘管理','安排候选人的面试时间并记录面试反馈。','ACTIVE',0,1,NULL),('recruitment.offer.accept','offer','[\"accept\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P3_RESTRICTED','high','recruitment_offer','Accept an approved offer and start onboarding.','2026-12-30 22:54:48','接受录用意向','招聘管理','确认候选人接受已获批准的录用意向，并启动入职办理。','ACTIVE',0,1,NULL),('recruitment.offer.manage','offer','[\"create\", \"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P3_RESTRICTED','high','recruitment_offer','Draft and submit versioned offers.','2026-12-30 22:54:48','管理录用意向','招聘管理','起草和提交录用意向，保留各次修改的版本。','ACTIVE',0,1,NULL),('recruitment.requisition.export','recruitment_requisition','[\"export\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium','recruitment_export','Export requisitions, budgets and recruitment statistics.','2026-12-30 22:54:48','导出招聘需求','招聘管理','下载招聘需求、预算和招聘进度统计。','ACTIVE',0,1,NULL),('recruitment.requisition.manage','recruitment_requisition','[\"create\", \"approve\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Create and approve requisition cases.','2026-12-30 22:54:48','管理招聘需求','招聘管理','创建招聘需求并办理需求审批。','ACTIVE',0,1,NULL),('recruitment.requisition.read','recruitment_requisition','[\"read\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read recruitment requisitions.','2026-12-30 22:54:48','读取招聘需求','招聘管理','查阅招聘需求的岗位、人数和当前进度。','ACTIVE',0,1,NULL),('recruitment.talent-pool.manage','talent_pool_tag','[\"create\", \"delete\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','medium',NULL,'Tag and untag candidates in the talent pool.','2026-12-30 22:54:48','管理人才库标签','招聘管理','为候选人添加或移除人才库标签。','ACTIVE',0,1,NULL),('reporting.dashboard.read','dashboard','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read role-scoped dashboards.','2026-12-30 22:54:48','读取报表看板','报表中心','查看角色有权访问的报表看板及其指标。','ACTIVE',0,1,NULL),('reporting.definition.manage','report_definition','[\"create\", \"update\", \"publish\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium','report_create','Create, version and publish report definitions from approved dimensions and metrics.','2026-12-30 22:54:48','管理报表定义','报表中心','使用已批准的统计维度和指标创建、修订、发布报表。','ACTIVE',0,1,NULL),('reporting.export','report','[\"export\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Export reports with a field whitelist and row cap.','2026-12-30 22:54:48','导出报表','报表中心','按允许导出的字段和记录条数下载报表。','ACTIVE',0,1,NULL),('reporting.export.read','export_job','[\"read\"]','[\"SELF\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read export job history with hashes, field whitelists and audit trail.','2026-12-30 22:54:48','读取报表导出任务','报表中心','查阅报表导出任务及其文件校验值、字段清单和审计记录。','ACTIVE',0,1,NULL),('reporting.report.read','report','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','medium',NULL,'Read report definitions and execute authorized report views.','2026-12-30 22:54:48','读取报表','报表中心','查阅报表口径，并运行获准访问的报表。','ACTIVE',0,1,NULL),('reporting.subscription.manage','report_subscription','[\"create\", \"update\", \"delete\"]','[\"SELF\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium','report_create','Create, pause or remove report subscriptions owned by the caller or role.','2026-12-30 22:54:48','管理报表订阅','报表中心','创建、暂停或删除自己或所属角色拥有的报表订阅。','ACTIVE',0,1,NULL),('system.backup.manage','backup_record','[\"create\", \"read\", \"restore\"]','[\"COMPANY\"]','P2_SENSITIVE','critical','system_config','Run backup and restore operations and read their evidence.','2026-12-30 22:54:48','管理系统备份','系统设置','执行系统备份或恢复，并查看操作记录。','ACTIVE',0,1,NULL),('system.dictionary.manage','dictionary','[\"create\", \"update\", \"delete\"]','[\"COMPANY\"]','P1_INTERNAL','high','system_config','Maintain tenant dictionaries through the Platform contract.','2026-12-30 22:54:48','管理数据字典','系统设置','维护公司使用的业务选项与数据字典条目。','ACTIVE',0,1,NULL),('system.parameter.manage','system_parameter','[\"create\", \"update\"]','[\"COMPANY\"]','P2_SENSITIVE','high','system_config','Maintain typed tenant parameters through the Platform contract.','2026-12-30 22:54:48','管理系统参数','系统设置','设置公司级参数，按参数要求录入相应类型的值。','ACTIVE',0,1,NULL),('system.settings.manage','system_setting','[\"create\", \"update\", \"delete\"]','[\"COMPANY\"]','P2_SENSITIVE','critical','system_config','Manage dictionaries, global parameters, file classifications and access policy.','2026-12-30 22:54:48','管理系统设置','系统设置','设置数据字典、全局参数、文件分类和访问策略。','ACTIVE',0,1,NULL),('talent.performance.manage','performance','[\"create\", \"update\", \"admin\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Manage performance cycles and reviews.','2026-12-30 22:54:48','管理绩效考核','人才管理','维护旧版绩效流程中的考核周期与评估记录。','ACTIVE',0,1,NULL),('talent.recruitment.manage','recruitment','[\"create\", \"update\", \"admin\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"CASE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Manage recruitment requisitions and candidates.','2026-12-30 22:54:48','管理招聘事务','人才管理','维护旧版招聘流程中的招聘需求与候选人资料。','ACTIVE',0,1,NULL),('talent.training.manage','training','[\"create\", \"update\", \"admin\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Manage training catalogues and attendance.','2026-12-30 22:54:48','管理培训事务','人才管理','维护旧版培训流程中的培训目录和出勤记录。','ACTIVE',0,1,NULL),('time.attendance.correct.request','attendance_correction','[\"request\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Request an attendance correction Case.','2026-12-30 22:54:48','申请考勤更正','考勤休假','针对需要修正的出勤记录发起更正审批。','ACTIVE',0,1,NULL),('time.attendance.device.read','attendance_device','[\"read\"]','[\"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read attendance device inventory and health status.','2026-12-30 22:54:48','读取考勤设备','考勤休假','查看考勤设备清单和设备运行状态。','ACTIVE',0,1,NULL),('time.attendance.export','attendance_day','[\"export\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Export attendance detail within the caller scope.','2026-12-30 22:54:48','导出考勤记录','考勤休假','下载授权范围内的考勤明细。','ACTIVE',0,1,NULL),('time.attendance.import','attendance_day','[\"import\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','time_calendar','Import raw punch and schedule rows through Time domain services.','2026-12-30 22:54:48','导入考勤记录','考勤休假','通过考勤导入模板批量录入原始打卡和排班记录。','ACTIVE',0,1,NULL),('time.attendance.manage','attendance_day','[\"create\", \"update\", \"correct\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high',NULL,'Manage and correct attendance.','2026-12-30 22:54:48','管理考勤记录','考勤休假','维护出勤记录并处理允许直接更正的考勤数据。','ACTIVE',0,1,NULL),('time.attendance.read','attendance_day','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read attendance days.','2026-12-30 22:54:48','读取考勤记录','考勤休假','按员工和日期查看授权范围内的出勤记录。','ACTIVE',0,1,NULL),('time.attendance.reopen','attendance_period','[\"reopen\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','time_calendar','Reopen a closed attendance period with an audited reason before recalculation.','2026-12-30 22:54:48','重开考勤期间','考勤休假','填写审计原因后重开已关账的考勤期间，供重新计算。','ACTIVE',0,1,NULL),('time.attendance.rule.manage','attendance_rule','[\"create\", \"update\", \"publish\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','time_calendar','Version and publish attendance rules such as grace periods and rounding.','2026-12-30 22:54:48','管理考勤规则','考勤休假','修订并发布迟到宽限、计时取整等考勤规则。','ACTIVE',0,1,NULL),('time.attendance.rule.read','attendance_rule','[\"read\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','low',NULL,'Read attendance rules and their effective versions.','2026-12-30 22:54:48','读取考勤规则','考勤休假','查看考勤规则的内容及各版本的适用时间。','ACTIVE',0,1,NULL),('time.calendar.manage','legal_entity_calendar','[\"create\", \"update\", \"publish\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','time_calendar','Configure and publish statutory holidays, rest days and workday calendar versions.','2026-12-30 22:54:48','管理公司日历','考勤休假','设置并发布公司工作日、休息日和法定节假日安排。','ACTIVE',0,1,NULL),('time.calendar.read','legal_entity_calendar','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','low',NULL,'Read legal entity calendars and holidays.','2026-12-30 22:54:48','读取公司日历','考勤休假','查看公司日历中的工作日、休息日和节假日。','ACTIVE',0,1,NULL),('time.leave.admin','leave_account','[\"grant\", \"adjust\", \"admin\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high',NULL,'Administer leave accounts and entries.','2026-12-30 22:54:48','发放及调整休假额度','考勤休假','为员工建立休假账户、发放额度并登记调整。','ACTIVE',0,1,NULL),('time.leave.import','leave_request','[\"import\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','time_leave','Import leave opening balances or historical leave through the leave ledger service.','2026-12-30 22:54:48','导入休假数据','考勤休假','批量录入休假期初余额或历史休假记录，变动计入休假台账。','ACTIVE',0,1,NULL),('time.leave.ledger.read','leave_ledger','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read append-only leave ledger entries and reconciliation summary.','2026-12-30 22:54:48','读取休假台账','考勤休假','查阅休假额度的逐笔增减记录及对账汇总。','ACTIVE',0,1,NULL),('time.leave.policy.manage','leave_policy_version','[\"create\", \"retire\"]','[\"COMPANY\"]','P2_SENSITIVE','high',NULL,'Append and retire company leave policy versions.','2026-12-30 22:54:48','管理休假政策版本','考勤休假','新增或停用有生效日期的公司休假政策版本。','ACTIVE',0,1,NULL),('time.leave.policy.read','leave_policy_version','[\"read\"]','[\"COMPANY\"]','P1_INTERNAL','low',NULL,'Read effective-dated leave policy versions.','2026-12-30 22:54:48','读取休假政策版本','考勤休假','查看休假政策各版本及其生效日期。','ACTIVE',0,1,NULL),('time.leave.read','leave_account','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read leave balances and records.','2026-12-30 22:54:48','读取休假账户','考勤休假','查看授权范围内的休假余额和休假记录。','ACTIVE',0,1,NULL),('time.leave.request','leave_request','[\"create\", \"withdraw\"]','[\"SELF\"]','P0_PUBLIC','low',NULL,'Submit or withdraw own leave requests.','2026-12-30 22:54:48','提交或撤回休假申请','考勤休假','通过原有流程提交或撤回本人休假申请。','ACTIVE',0,1,NULL),('time.leave.request.cancel','leave_request','[\"cancel\"]','[\"SELF\"]','P0_PUBLIC','low',NULL,'Cancel own leave request and release its reservation.','2026-12-30 22:54:48','取消休假申请','考勤休假','通过原有流程取消本人休假申请，释放已占用的额度。','ACTIVE',0,1,NULL),('time.leave.request.on-behalf','leave_request','[\"create\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high',NULL,'Submit a leave request on behalf of an authorized employee.','2026-12-30 22:54:48','代提休假申请','考勤休假','为授权范围内选定的员工发起休假申请。','ACTIVE',0,1,NULL),('time.leave.type.manage','leave_type','[\"create\", \"update\", \"disable\"]','[\"COMPANY\"]','P1_INTERNAL','high',NULL,'Maintain leave type identity and display facts for the company.','2026-12-30 22:54:48','管理假别','考勤休假','维护公司使用的假别及其名称等基本资料。','ACTIVE',0,1,NULL),('time.overtime.confirm','overtime_request','[\"confirm\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','time_overtime','Confirm actual overtime minutes separately from the declared amount.','2026-12-30 22:54:48','确认加班申请','考勤休假','核实实际加班时长，并与申请时长分别记录。','ACTIVE',0,1,NULL),('time.overtime.manage','overtime_request','[\"create\", \"update\", \"approve\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','time_overtime','Manage overtime policies, confirmations and time-off conversion.','2026-12-30 22:54:48','管理加班申请','考勤休假','维护加班政策，处理加班确认及调休折算。','ACTIVE',0,1,NULL),('time.overtime.read','overtime_request','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read overtime requests, confirmations and time-off balances.','2026-12-30 22:54:48','读取加班申请','考勤休假','查看加班申请、确认结果和由加班产生的调休余额。','ACTIVE',0,1,NULL),('time.overtime.request','overtime_request','[\"create\", \"withdraw\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P0_PUBLIC','low',NULL,'Submit or withdraw overtime requests for an explicit authorized subject.','2026-12-30 22:54:48','提交或撤回加班申请','考勤休假','为授权范围内选定的员工提交或撤回加班申请。','ACTIVE',0,1,NULL),('time.overtime.settle','overtime_settlement','[\"settle\", \"reverse\"]','[\"PAYROLL_RUN\", \"COMPANY\"]','P2_SENSITIVE','critical','payroll_publish','Settle overtime through pay or time-off and reverse an erroneous settlement.','2026-12-30 22:54:48','结算或冲销加班','考勤休假','将确认后的加班计入薪资或调休，并可冲销错误的结算。','ACTIVE',0,1,NULL),('time.punch.import','punch_record','[\"import\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high',NULL,'Import raw device punches idempotently.','2026-12-30 22:54:48','导入打卡记录','考勤休假','从考勤设备导入原始打卡，同一条记录重复导入时只保留一份。','ACTIVE',0,1,NULL),('time.punch.read','punch_record','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read raw punch evidence within the caller scope.','2026-12-30 22:54:48','读取打卡记录','考勤休假','查看授权范围内的原始打卡时间及相关凭据。','ACTIVE',0,1,NULL),('time.shift.manage','shift_template','[\"create\", \"update\", \"disable\"]','[\"COMPANY\"]','P1_INTERNAL','high','time_calendar','Create, revise and disable company shift templates.','2026-12-30 22:54:48','管理班次模板','考勤休假','新建、修订或停用公司排班使用的班次模板。','ACTIVE',0,1,NULL),('time.shift.read','shift_template','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','low',NULL,'Read shift templates.','2026-12-30 22:54:48','读取班次模板','考勤休假','查看班次模板的工作时间等设置。','ACTIVE',0,1,NULL),('time.shift.schedule.manage','shift_schedule','[\"create\", \"update\", \"publish\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','time_calendar','Create and publish shift schedules for an org unit.','2026-12-30 22:54:48','管理排班计划','考勤休假','为指定组织单元编制并发布排班计划。','ACTIVE',0,1,NULL),('time.shift.schedule.read','shift_schedule','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','low',NULL,'Read published shift schedules.','2026-12-30 22:54:48','读取排班计划','考勤休假','查阅已经发布的员工排班计划。','ACTIVE',0,1,NULL),('time.timeoff.read','timeoff_balance','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','low',NULL,'Read time-off-in-lieu balances derived from confirmed overtime settlements.','2026-12-30 22:54:48','读取调休余额','考勤休假','查阅已结算加班形成的可用调休余额。','ACTIVE',0,1,NULL),('time.travel.approve','travel_request','[\"approve\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','high','time_travel','Approve or reject a business-travel request.','2026-12-30 22:54:48','审批出差申请','考勤休假','同意或驳回待处理的出差申请。','ACTIVE',0,1,NULL),('time.travel.expense','travel_expense','[\"create\", \"update\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','time_travel','Register travel expenses and receipts against a budget.','2026-12-30 22:54:48','维护差旅费用','考勤休假','在差旅预算下登记或更新费用与票据。','ACTIVE',0,1,NULL),('time.travel.expense.manage','travel_expense','[\"create\", \"update\", \"submit\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P2_SENSITIVE','high','time_travel','Register and submit travel expenses against an approved request and budget.','2026-12-30 22:54:48','管理差旅报销','考勤休假','根据已批准的出差申请和预算填报并提交差旅报销。','ACTIVE',0,1,NULL),('time.travel.policy.manage','travel_policy','[\"create\", \"update\", \"publish\"]','[\"COMPANY\"]','P1_INTERNAL','high','time_travel','Version and publish travel policies.','2026-12-30 22:54:48','管理差旅政策','考勤休假','修订并发布差旅政策及其费用标准。','ACTIVE',0,1,NULL),('time.travel.policy.read','travel_policy','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','low',NULL,'Read travel policy versions and expense limits.','2026-12-30 22:54:48','读取差旅政策','考勤休假','查看差旅政策的各版本和对应费用限额。','ACTIVE',0,1,NULL),('time.travel.read','travel_request','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read business-travel requests, changes and reports.','2026-12-30 22:54:48','读取出差申请','考勤休假','查看出差申请、行程变更和出差报告。','ACTIVE',0,1,NULL),('time.travel.request','travel_request','[\"create\", \"update\", \"cancel\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P0_PUBLIC','low',NULL,'Create, change or cancel business-travel requests for an explicit authorized subject.','2026-12-30 22:54:48','提交或取消出差申请','考勤休假','为授权范围内选定的员工提交、变更或取消出差申请。','ACTIVE',0,1,NULL),('training.checkin.manage','training_checkin','[\"create\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Record training attendance check-ins.','2026-12-30 22:54:48','登记培训签到','培训管理','登记员工在培训场次的到场签到。','ACTIVE',0,1,NULL),('training.completion.manage','training_enrollment','[\"complete\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Record training attendance and completion.','2026-12-30 22:54:48','登记培训完成情况','培训管理','记录员工的培训出勤和完成情况。','ACTIVE',0,1,NULL),('training.course.manage','training_course','[\"create\", \"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Maintain course catalogues and materials.','2026-12-30 22:54:48','管理培训课程','培训管理','维护课程资料、课程目录及培训材料。','ACTIVE',0,1,NULL),('training.enrollment.manage','training_enrollment','[\"create\", \"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Enrol employees in training sessions.','2026-12-30 22:54:48','管理培训报名','培训管理','为员工登记参加指定培训场次。','ACTIVE',0,1,NULL),('training.exam.manage','training_exam','[\"create\", \"update\", \"publish\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Author, publish and grade training exams.','2026-12-30 22:54:48','管理培训考试','培训管理','编制、发布培训考试，并登记评卷结果。','ACTIVE',0,1,NULL),('training.feedback.manage','training_feedback','[\"create\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','low',NULL,'Record training feedback and effectiveness scores.','2026-12-30 22:54:48','登记培训反馈','培训管理','记录参训反馈和培训效果评分。','ACTIVE',0,1,NULL),('training.plan.manage','training_plan','[\"create\", \"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Plan annual training curricula and budgets.','2026-12-30 22:54:48','管理培训计划','培训管理','编制年度培训安排和经费预算。','ACTIVE',0,1,NULL),('training.program.manage','training_program','[\"create\", \"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Manage training programs.','2026-12-30 22:54:48','管理培训项目','培训管理','维护培训项目的基本资料。','ACTIVE',0,1,NULL),('training.program.read','training_program','[\"read\"]','[\"SELF\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','low',NULL,'Read training programs.','2026-12-30 22:54:48','读取培训项目','培训管理','查阅已登记的培训项目及其资料。','ACTIVE',0,1,NULL),('training.record.read','training_record','[\"read\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','low',NULL,'Read consolidated training records and certificates.','2026-12-30 22:54:48','读取培训记录','培训管理','查阅汇总后的员工培训记录和证书。','ACTIVE',0,1,NULL),('training.report.read','training_enrollment','[\"read\"]','[\"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read training attendance reports.','2026-12-30 22:54:48','读取培训报表','培训管理','查看培训出勤的汇总报表。','ACTIVE',0,1,NULL),('training.session.manage','training_session','[\"create\", \"update\"]','[\"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Schedule training sessions with capacity.','2026-12-30 22:54:48','管理培训场次','培训管理','安排具体培训场次的时间与可报名人数。','ACTIVE',0,1,NULL),('workflow.case.admin','case','[\"admin\", \"reassign\"]','[\"CASE\", \"COMPANY\"]','P2_SENSITIVE','critical',NULL,'Administer workflow cases.','2026-12-30 22:54:48','管理审批事项及改派','审批流程','管理有权处理的审批事项，包括改派办理人。','ACTIVE',0,1,NULL),('workflow.case.create','case','[\"create\"]','[\"SELF\", \"MANAGED\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Create a workflow case.','2026-12-30 22:54:48','创建审批事项','审批流程','发起一条需要按流程办理的审批事项。','ACTIVE',0,1,NULL),('workflow.case.decide','case','[\"decide\"]','[\"CASE\", \"MANAGED\"]','P1_INTERNAL','high',NULL,'Record a decision on an assigned case.','2026-12-30 22:54:48','作出审批决定','审批流程','对分派给自己的审批事项记录同意或驳回等决定。','ACTIVE',0,1,NULL),('workflow.case.read','case','[\"read\"]','[\"SELF\", \"MANAGED\", \"CASE\", \"ORG_UNIT\", \"ORG_SUBTREE\", \"COMPANY\"]','P1_INTERNAL','medium',NULL,'Read workflow cases visible through a membership anchor.','2026-12-30 22:54:48','读取审批事项','审批流程','查阅自己有权参与或访问的审批事项及其进度。','ACTIVE',0,1,NULL),('workflow.template.manage','workflow_definition','[\"create\", \"update\", \"publish\"]','[\"COMPANY\"]','P1_INTERNAL','high','workflow_admin','Create, version and publish approval workflow templates and node rules.','2026-12-30 22:54:48','管理审批流程模板','审批流程','建立、修订和发布审批流程模板，设置各环节的办理规则。','ACTIVE',0,1,NULL);
/*!40000 ALTER TABLE `capabilities` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `case_events`
--

DROP TABLE IF EXISTS `case_events`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `case_events` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `case_id` bigint unsigned NOT NULL,
  `event_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `actor_user_id` bigint unsigned DEFAULT NULL,
  `payload_json` json NOT NULL,
  `occurred_at` timestamp NOT NULL,
  PRIMARY KEY (`id`),
  KEY `case_events_case_id_occurred_at_index` (`case_id`,`occurred_at`)
) ENGINE=InnoDB AUTO_INCREMENT=31 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `case_events`
--

LOCK TABLES `case_events` WRITE;
/*!40000 ALTER TABLE `case_events` DISABLE KEYS */;
INSERT INTO `case_events` VALUES (1,1,'case.created',1,'{\"type\": \"NOTICE_APPROVAL\", \"case_id\": 1, \"template_version\": 1}','2026-12-30 23:13:31'),(2,1,'case.submitted',1,'{\"case_id\": 1, \"node_key\": \"hr_review\"}','2026-12-30 23:13:31'),(3,1,'case.approved',NULL,'{\"case_id\": 1, \"decision_id\": 1}','2026-12-30 23:14:28'),(4,1,'decision.recorded',2,'{\"action\": \"APPROVE\", \"case_id\": 1, \"comment\": \"AI_TEST_R38_APPROVE\", \"node_key\": \"hr_review\", \"decision_id\": 1, \"delegation_id\": null, \"admin_override\": false, \"requester_user_id\": 1, \"on_behalf_of_user_id\": null}','2026-12-30 23:14:28'),(5,2,'case.created',1,'{\"type\": \"NOTICE_APPROVAL\", \"case_id\": 2, \"template_version\": 1}','2026-12-30 23:17:04'),(6,2,'case.submitted',1,'{\"case_id\": 2, \"node_key\": \"hr_review\"}','2026-12-30 23:17:04'),(7,2,'case.approved',NULL,'{\"case_id\": 2, \"decision_id\": 2}','2026-12-30 23:17:06'),(8,2,'decision.recorded',2,'{\"action\": \"APPROVE\", \"case_id\": 2, \"comment\": \"AI_TEST_R38_APPROVE2\", \"node_key\": \"hr_review\", \"decision_id\": 2, \"delegation_id\": null, \"admin_override\": false, \"requester_user_id\": 1, \"on_behalf_of_user_id\": null}','2026-12-30 23:17:06'),(9,3,'case.created',1,'{\"type\": \"NOTICE_APPROVAL\", \"case_id\": 3, \"template_version\": 1}','2026-12-30 23:20:05'),(10,3,'case.submitted',1,'{\"case_id\": 3, \"node_key\": \"hr_review\"}','2026-12-30 23:20:05'),(11,3,'case.approved',NULL,'{\"case_id\": 3, \"decision_id\": 3}','2026-12-30 23:20:45'),(12,3,'decision.recorded',2,'{\"action\": \"APPROVE\", \"case_id\": 3, \"comment\": \"AI_TEST_R38_APPROVE3\", \"node_key\": \"hr_review\", \"decision_id\": 3, \"delegation_id\": null, \"admin_override\": false, \"requester_user_id\": 1, \"on_behalf_of_user_id\": null}','2026-12-30 23:20:45'),(13,4,'case.created',1,'{\"type\": \"NOTICE_APPROVAL\", \"case_id\": 4, \"template_version\": 1}','2026-12-30 23:21:02'),(14,4,'case.submitted',1,'{\"case_id\": 4, \"node_key\": \"hr_review\"}','2026-12-30 23:21:02'),(15,4,'case.approved',NULL,'{\"case_id\": 4, \"decision_id\": 4}','2026-12-30 23:21:04'),(16,4,'decision.recorded',2,'{\"action\": \"APPROVE\", \"case_id\": 4, \"comment\": \"AI_TEST_R38_APPROVE4\", \"node_key\": \"hr_review\", \"decision_id\": 4, \"delegation_id\": null, \"admin_override\": false, \"requester_user_id\": 1, \"on_behalf_of_user_id\": null}','2026-12-30 23:21:04'),(17,5,'case.created',1,'{\"type\": \"NOTICE_APPROVAL\", \"case_id\": 5, \"template_version\": 1}','2026-12-30 23:21:17'),(18,5,'case.submitted',1,'{\"case_id\": 5, \"node_key\": \"hr_review\"}','2026-12-30 23:21:17'),(19,5,'case.approved',NULL,'{\"case_id\": 5, \"decision_id\": 5}','2026-12-30 23:21:54'),(20,5,'decision.recorded',2,'{\"action\": \"APPROVE\", \"case_id\": 5, \"comment\": \"AI_TEST_R38_APPROVE5\", \"node_key\": \"hr_review\", \"decision_id\": 5, \"delegation_id\": null, \"admin_override\": false, \"requester_user_id\": 1, \"on_behalf_of_user_id\": null}','2026-12-30 23:21:54'),(21,6,'case.created',1,'{\"type\": \"NOTICE_APPROVAL\", \"case_id\": 6, \"template_version\": 1}','2026-12-30 23:22:08'),(22,6,'case.submitted',1,'{\"case_id\": 6, \"node_key\": \"hr_review\"}','2026-12-30 23:22:08'),(23,6,'case.approved',NULL,'{\"case_id\": 6, \"decision_id\": 6}','2026-12-30 23:22:10'),(24,6,'decision.recorded',2,'{\"action\": \"APPROVE\", \"case_id\": 6, \"comment\": \"AI_TEST_R38_APPROVE6\", \"node_key\": \"hr_review\", \"decision_id\": 6, \"delegation_id\": null, \"admin_override\": false, \"requester_user_id\": 1, \"on_behalf_of_user_id\": null}','2026-12-30 23:22:10'),(25,7,'case.created',1,'{\"type\": \"NOTICE_APPROVAL\", \"case_id\": 7, \"template_version\": 1}','2026-12-30 23:23:19'),(26,7,'case.submitted',1,'{\"case_id\": 7, \"node_key\": \"hr_review\"}','2026-12-30 23:23:19'),(27,7,'case.approved',NULL,'{\"case_id\": 7, \"decision_id\": 7}','2026-12-30 23:23:21'),(28,7,'decision.recorded',2,'{\"action\": \"APPROVE\", \"case_id\": 7, \"comment\": \"AI_TEST_R38_APPROVE7\", \"node_key\": \"hr_review\", \"decision_id\": 7, \"delegation_id\": null, \"admin_override\": false, \"requester_user_id\": 1, \"on_behalf_of_user_id\": null}','2026-12-30 23:23:21'),(29,8,'case.created',1,'{\"type\": \"NOTICE_APPROVAL\", \"case_id\": 8, \"template_version\": 1}','2026-12-30 23:29:40'),(30,8,'case.submitted',1,'{\"case_id\": 8, \"node_key\": \"hr_review\"}','2026-12-30 23:29:40');
/*!40000 ALTER TABLE `case_events` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `case_members`
--

DROP TABLE IF EXISTS `case_members`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `case_members` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `case_id` bigint unsigned NOT NULL,
  `user_id` bigint unsigned NOT NULL,
  `role` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `case_members_case_id_user_id_role_unique` (`case_id`,`user_id`,`role`),
  KEY `case_members_user_id_role_index` (`user_id`,`role`)
) ENGINE=InnoDB AUTO_INCREMENT=17 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `case_members`
--

LOCK TABLES `case_members` WRITE;
/*!40000 ALTER TABLE `case_members` DISABLE KEYS */;
INSERT INTO `case_members` VALUES (1,1,1,'REQUESTER','2026-12-30 23:13:31'),(2,1,2,'APPROVER','2026-12-30 23:13:31'),(3,2,1,'REQUESTER','2026-12-30 23:17:04'),(4,2,2,'APPROVER','2026-12-30 23:17:04'),(5,3,1,'REQUESTER','2026-12-30 23:20:05'),(6,3,2,'APPROVER','2026-12-30 23:20:05'),(7,4,1,'REQUESTER','2026-12-30 23:21:02'),(8,4,2,'APPROVER','2026-12-30 23:21:02'),(9,5,1,'REQUESTER','2026-12-30 23:21:17'),(10,5,2,'APPROVER','2026-12-30 23:21:17'),(11,6,1,'REQUESTER','2026-12-30 23:22:08'),(12,6,2,'APPROVER','2026-12-30 23:22:08'),(13,7,1,'REQUESTER','2026-12-30 23:23:19'),(14,7,2,'APPROVER','2026-12-30 23:23:19'),(15,8,1,'REQUESTER','2026-12-30 23:29:40'),(16,8,2,'APPROVER','2026-12-30 23:29:40');
/*!40000 ALTER TABLE `case_members` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `cases`
--

DROP TABLE IF EXISTS `cases`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `cases` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `case_no` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `subject_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `subject_id` bigint unsigned DEFAULT NULL,
  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `payload_json` json NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `effect_status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'NONE',
  `requester_user_id` bigint unsigned NOT NULL,
  `template_id` bigint unsigned DEFAULT NULL,
  `template_version` int unsigned NOT NULL,
  `template_snapshot_json` json DEFAULT NULL,
  `business_date` date NOT NULL,
  `submitted_at` timestamp NULL DEFAULT NULL,
  `closed_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `cases_case_no_unique` (`case_no`)
) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `cases`
--

LOCK TABLES `cases` WRITE;
/*!40000 ALTER TABLE `cases` DISABLE KEYS */;
INSERT INTO `cases` VALUES (1,'CASE-20261230-000001','NOTICE_APPROVAL','notice',1,'AI_TEST_20261230_R38_NOTICE','{\"title\": \"AI_TEST_20261230_R38_NOTICE\", \"notice_id\": 1, \"audience_count\": 7, \"recipient_user_ids\": [1, 2, 3, 4, 5, 6, 7]}','APPROVED','NONE',1,19,1,'{\"code\": \"notice.approval\", \"name\": \"公告审批\", \"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"公告审核\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [], \"template_id\": 19, \"snapshotted_at\": \"2026-12-30T23:13:31Z\", \"template_version\": 1}','2026-12-31','2026-12-30 23:13:31','2026-12-30 23:14:28','2026-12-30 23:13:31','2026-12-30 23:14:28'),(2,'CASE-20261230-000002','NOTICE_APPROVAL','notice',2,'AI_TEST_20261230_R38_NOTICE2','{\"title\": \"AI_TEST_20261230_R38_NOTICE2\", \"notice_id\": 2, \"audience_count\": 7, \"recipient_user_ids\": [1, 2, 3, 4, 5, 6, 7]}','APPROVED','NONE',1,19,1,'{\"code\": \"notice.approval\", \"name\": \"公告审批\", \"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"公告审核\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [], \"template_id\": 19, \"snapshotted_at\": \"2026-12-30T23:17:04Z\", \"template_version\": 1}','2026-12-31','2026-12-30 23:17:04','2026-12-30 23:17:06','2026-12-30 23:17:04','2026-12-30 23:17:06'),(3,'CASE-20261230-000003','NOTICE_APPROVAL','notice',3,'AI_TEST_20261230_R38_NOTICE3','{\"title\": \"AI_TEST_20261230_R38_NOTICE3\", \"notice_id\": 3, \"audience_count\": 7, \"recipient_user_ids\": [1, 2, 3, 4, 5, 6, 7]}','APPROVED','NONE',1,19,1,'{\"code\": \"notice.approval\", \"name\": \"公告审批\", \"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"公告审核\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [], \"template_id\": 19, \"snapshotted_at\": \"2026-12-30T23:20:05Z\", \"template_version\": 1}','2026-12-31','2026-12-30 23:20:05','2026-12-30 23:20:45','2026-12-30 23:20:05','2026-12-30 23:20:45'),(4,'CASE-20261230-000004','NOTICE_APPROVAL','notice',4,'AI_TEST_20261230_R38_NOTICE4','{\"title\": \"AI_TEST_20261230_R38_NOTICE4\", \"notice_id\": 4, \"audience_count\": 7, \"recipient_user_ids\": [1, 2, 3, 4, 5, 6, 7]}','APPROVED','NONE',1,19,1,'{\"code\": \"notice.approval\", \"name\": \"公告审批\", \"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"公告审核\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [], \"template_id\": 19, \"snapshotted_at\": \"2026-12-30T23:21:02Z\", \"template_version\": 1}','2026-12-31','2026-12-30 23:21:02','2026-12-30 23:21:04','2026-12-30 23:21:02','2026-12-30 23:21:04'),(5,'CASE-20261230-000005','NOTICE_APPROVAL','notice',5,'AI_TEST_20261230_R38_NOTICE5','{\"title\": \"AI_TEST_20261230_R38_NOTICE5\", \"notice_id\": 5, \"audience_count\": 7, \"recipient_user_ids\": [1, 2, 3, 4, 5, 6, 7]}','APPROVED','NONE',1,19,1,'{\"code\": \"notice.approval\", \"name\": \"公告审批\", \"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"公告审核\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [], \"template_id\": 19, \"snapshotted_at\": \"2026-12-30T23:21:17Z\", \"template_version\": 1}','2026-12-31','2026-12-30 23:21:17','2026-12-30 23:21:54','2026-12-30 23:21:17','2026-12-30 23:21:54'),(6,'CASE-20261230-000006','NOTICE_APPROVAL','notice',6,'AI_TEST_20261230_R38_NOTICE6','{\"title\": \"AI_TEST_20261230_R38_NOTICE6\", \"notice_id\": 6, \"audience_count\": 7, \"recipient_user_ids\": [1, 2, 3, 4, 5, 6, 7]}','APPROVED','NONE',1,19,1,'{\"code\": \"notice.approval\", \"name\": \"公告审批\", \"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"公告审核\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [], \"template_id\": 19, \"snapshotted_at\": \"2026-12-30T23:22:08Z\", \"template_version\": 1}','2026-12-31','2026-12-30 23:22:08','2026-12-30 23:22:10','2026-12-30 23:22:08','2026-12-30 23:22:10'),(7,'CASE-20261230-000007','NOTICE_APPROVAL','notice',7,'AI_TEST_20261230_R38_NOTICE7','{\"title\": \"AI_TEST_20261230_R38_NOTICE7\", \"notice_id\": 7, \"audience_count\": 7, \"recipient_user_ids\": [1, 2, 3, 4, 5, 6, 7]}','APPROVED','NONE',1,19,1,'{\"code\": \"notice.approval\", \"name\": \"公告审批\", \"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"公告审核\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [], \"template_id\": 19, \"snapshotted_at\": \"2026-12-30T23:23:19Z\", \"template_version\": 1}','2026-12-31','2026-12-30 23:23:19','2026-12-30 23:23:21','2026-12-30 23:23:19','2026-12-30 23:23:21'),(8,'CASE-20261230-000008','NOTICE_APPROVAL','notice',9,'AI_TEST_20261230_R38_DRAFT8','{\"title\": \"AI_TEST_20261230_R38_DRAFT8\", \"notice_id\": 9, \"audience_count\": 7, \"recipient_user_ids\": [1, 2, 3, 4, 5, 6, 7]}','SUBMITTED','NONE',1,19,1,'{\"code\": \"notice.approval\", \"name\": \"公告审批\", \"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"公告审核\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [], \"template_id\": 19, \"snapshotted_at\": \"2026-12-30T23:29:40Z\", \"template_version\": 1}','2026-12-31','2026-12-30 23:29:40',NULL,'2026-12-30 23:29:40','2026-12-30 23:29:40');
/*!40000 ALTER TABLE `cases` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `company_profile`
--

DROP TABLE IF EXISTS `company_profile`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `company_profile` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `country_code` varchar(2) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CN',
  `timezone` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Asia/Shanghai',
  `currency_code` varchar(3) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CNY',
  `calendar_policy_json` json DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `company_profile`
--

LOCK TABLES `company_profile` WRITE;
/*!40000 ALTER TABLE `company_profile` DISABLE KEYS */;
INSERT INTO `company_profile` VALUES (1,'锦禾人事管理系统','CN','Asia/Shanghai','CNY',NULL,'2026-12-30 22:53:43','2026-12-30 22:54:48');
/*!40000 ALTER TABLE `company_profile` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `contract_templates`
--

DROP TABLE IF EXISTS `contract_templates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `contract_templates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `body` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `published_at` datetime(6) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `contract_templates_code_version_unique` (`code`,`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `contract_templates`
--

LOCK TABLES `contract_templates` WRITE;
/*!40000 ALTER TABLE `contract_templates` DISABLE KEYS */;
/*!40000 ALTER TABLE `contract_templates` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `dashboard_snapshots`
--

DROP TABLE IF EXISTS `dashboard_snapshots`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `dashboard_snapshots` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `metric_code` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `as_of` date NOT NULL,
  `value` bigint NOT NULL DEFAULT '0',
  `unit` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'COUNT',
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'AVAILABLE',
  `reason` text COLLATE utf8mb4_unicode_ci,
  `source_hash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `scope_hash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `payload_json` json DEFAULT NULL,
  `computed_at` timestamp NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `dashboard_snapshots_metric_code_as_of_scope_hash_unique` (`metric_code`,`as_of`,`scope_hash`)
) ENGINE=InnoDB AUTO_INCREMENT=302 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `dashboard_snapshots`
--

LOCK TABLES `dashboard_snapshots` WRITE;
/*!40000 ALTER TABLE `dashboard_snapshots` DISABLE KEYS */;
INSERT INTO `dashboard_snapshots` VALUES (1,'headcount','2026-12-31',18,'PERSON','AVAILABLE',NULL,'4e824eac1dd5ad196d424e16512dc1380912cddac51c86ebeeac3a1cd313ddfa','be52cce1a3a1545f56d27ac5c499abe7f0176f93e3c7d75975919dc872758774','{\"item_ids\": [\"1\", \"2\", \"3\", \"4\", \"5\", \"6\", \"1001\", \"1002\", \"1003\", \"1004\", \"1005\", \"1006\", \"1007\", \"1008\", \"1009\", \"1010\", \"1011\", \"1012\"]}','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(2,'probation','2026-12-31',1,'PERSON','AVAILABLE',NULL,'0b990f83d6f9c87da96d06df2875240e0ab4c40407abf0119a92957714a6bc97','289d839fc5d7afe758badee779d0d16914c2d0fe3abaae87ab62860257841975','{\"item_ids\": [\"1012\"]}','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(3,'contract_expiring','2026-12-31',0,'CONTRACT','AVAILABLE',NULL,'96a91b97cbeb55d6d2e61ef631fcceaa61c9c968928c388c24595e6c4c620dff','1735e3d07bcf0632b3b62db1ffdca22642e34ec1046c2f7c988ef1ab0e79dbff','{\"item_ids\": []}','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(4,'pending_approvals','2026-12-31',0,'ITEM','AVAILABLE',NULL,'f8946fefbff241f0ce2e6549918f96a96c8bd63e7bad2f777c6736b866faff40','e7ca8d0c0ef16ed747d745e265e071842de2501fefdc8309953ffec4c2cbef53','{\"item_ids\": []}','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(5,'leave_liability','2026-12-31',96000,'MINUTE','AVAILABLE',NULL,'cfc863f2ed64e451991309464d042fb9f93f99c4c7c18ff275faf269e1df7a50','53382d85a7e3cd728649294a31872f651753bec8846f649f848388c13884f960','{\"item_ids\": [\"1:1\", \"2:1\", \"3:1\", \"4:1\", \"5:1\", \"6:1\", \"1001:1\", \"1002:1\", \"1003:1\", \"1004:1\", \"1005:1\", \"1006:1\", \"1007:1\", \"1008:1\", \"1009:1\", \"1010:1\", \"1011:1\"]}','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(6,'payroll_cost_by_entity','2026-12-31',0,'CNY_CENT','AVAILABLE',NULL,'b678d299ce46416466ac294530ab18d0e94635dbb440e78f5b3956d071ddd3df','e3301322667fe6607b60dbe2101406875deb293a52aaf2793c81b57e0264c5a9','{\"item_ids\": []}','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(7,'recruitment_funnel','2026-12-31',0,'PERSON','AVAILABLE',NULL,'6a3e7b1b4b932ad21ae23b92e3cf4dcc0dd104ee66d6fb4f1dd1993b4e6bbfe2','424d1975711726a6aa89edd457c682725fdabb494d205a04f50a4d2e74f1c461','{\"item_ids\": []}','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(64,'headcount','2026-12-31',4,'PERSON','AVAILABLE',NULL,'7c4c9f3fe778cc949efc496b50e317502a7cd0dea6422380b969cfed3a4f9969','290ec1f87573dd9bd026164a816530867e3e4fd137f20a5db1cfc5b8a8996fdc','{\"item_ids\": [\"2\", \"3\", \"4\", \"5\"]}','2026-12-30 23:09:50','2026-12-30 23:09:50','2026-12-30 23:09:50'),(65,'probation','2026-12-31',0,'PERSON','AVAILABLE',NULL,'abe40043dd6baf6cf6e0dd7a2fe07ebd8a2dd3345065e03ccdf69f7a00cb1a93','67b02f32135baf971d2f5388220b7f0f35debb5e7e91867d6dcad4ef20a8720d','{\"item_ids\": []}','2026-12-30 23:09:50','2026-12-30 23:09:50','2026-12-30 23:09:50'),(66,'contract_expiring','2026-12-31',0,'CONTRACT','AVAILABLE',NULL,'96a91b97cbeb55d6d2e61ef631fcceaa61c9c968928c388c24595e6c4c620dff','8947fd26ffabf50afc36d7810b6c30f406e3e7357c507ee8b2a653b00d8f1491','{\"item_ids\": []}','2026-12-30 23:09:50','2026-12-30 23:09:50','2026-12-30 23:09:50'),(67,'pending_approvals','2026-12-31',0,'ITEM','AVAILABLE',NULL,'f8946fefbff241f0ce2e6549918f96a96c8bd63e7bad2f777c6736b866faff40','05851aeff7ede1a300b2b3a9afe05780592631122be687958449b7d23d227876','{\"item_ids\": []}','2026-12-30 23:09:50','2026-12-30 23:09:50','2026-12-30 23:09:50'),(68,'leave_liability','2026-12-31',28800,'MINUTE','AVAILABLE',NULL,'059ac265858b75acab59077f2cf0f2e947f7b30d49c6aed89373e761f742d5af','fdb5e8132437b0e191d4e3adb37ea4754b425bc1e68e729a355ace3e0335c37e','{\"item_ids\": [\"2:1\", \"3:1\", \"4:1\", \"5:1\"]}','2026-12-30 23:09:50','2026-12-30 23:09:50','2026-12-30 23:09:50'),(69,'payroll_cost_by_entity','2026-12-31',0,'CNY_CENT','FORBIDDEN','当前账号无权查看薪酬金额，成本与单人明细均不展示。','19faea80fb42cc77c89fccdea11c38c3789c45d879450230b1ebd94cf746256d','fec5c390bb3978a34b261412b7b28416bbaca2919e15d4529d8b3ac9e1a33fbe','{\"item_ids\": []}','2026-12-30 23:09:50','2026-12-30 23:09:50','2026-12-30 23:09:50'),(70,'recruitment_funnel','2026-12-31',0,'PERSON','AVAILABLE',NULL,'6a3e7b1b4b932ad21ae23b92e3cf4dcc0dd104ee66d6fb4f1dd1993b4e6bbfe2','2a92e822cf7397a401d0bbdca95c2bbe23e8b0825939563444f7cc9d3545257d','{\"item_ids\": []}','2026-12-30 23:09:50','2026-12-30 23:09:50','2026-12-30 23:09:50'),(71,'headcount','2026-12-31',18,'PERSON','AVAILABLE',NULL,'4e824eac1dd5ad196d424e16512dc1380912cddac51c86ebeeac3a1cd313ddfa','f488193f1beacd3cb2171845022508d2f3a53289a731a16c3bb9981d2573790c','{\"item_ids\": [\"1\", \"2\", \"3\", \"4\", \"5\", \"6\", \"1001\", \"1002\", \"1003\", \"1004\", \"1005\", \"1006\", \"1007\", \"1008\", \"1009\", \"1010\", \"1011\", \"1012\"]}','2026-12-30 23:09:53','2026-12-30 23:09:53','2026-12-30 23:09:53'),(72,'probation','2026-12-31',1,'PERSON','AVAILABLE',NULL,'0b990f83d6f9c87da96d06df2875240e0ab4c40407abf0119a92957714a6bc97','5b08ef88493bee5a591e54739429da608bde582dd44b978ca74eb755efa724ae','{\"item_ids\": [\"1012\"]}','2026-12-30 23:09:53','2026-12-30 23:09:53','2026-12-30 23:09:53'),(73,'contract_expiring','2026-12-31',0,'CONTRACT','AVAILABLE',NULL,'96a91b97cbeb55d6d2e61ef631fcceaa61c9c968928c388c24595e6c4c620dff','6d4e974e5325221dd8ef84496ae42dcc49fef6abf6ce0f20eb06bb269ebf2198','{\"item_ids\": []}','2026-12-30 23:09:53','2026-12-30 23:09:53','2026-12-30 23:09:53'),(74,'pending_approvals','2026-12-31',0,'ITEM','AVAILABLE',NULL,'f8946fefbff241f0ce2e6549918f96a96c8bd63e7bad2f777c6736b866faff40','490084591f4086c2596555257a70163797d01d26074d1df1a970ab2ca3aa0b03','{\"item_ids\": []}','2026-12-30 23:09:53','2026-12-30 23:09:53','2026-12-30 23:09:53'),(75,'leave_liability','2026-12-31',96000,'MINUTE','AVAILABLE',NULL,'cfc863f2ed64e451991309464d042fb9f93f99c4c7c18ff275faf269e1df7a50','ace20fefa51dcc7c6f13aedc57b52d8ae83a4cbddd597e7f826fa0b5deab4cfb','{\"item_ids\": [\"1:1\", \"2:1\", \"3:1\", \"4:1\", \"5:1\", \"6:1\", \"1001:1\", \"1002:1\", \"1003:1\", \"1004:1\", \"1005:1\", \"1006:1\", \"1007:1\", \"1008:1\", \"1009:1\", \"1010:1\", \"1011:1\"]}','2026-12-30 23:09:53','2026-12-30 23:09:53','2026-12-30 23:09:53'),(76,'payroll_cost_by_entity','2026-12-31',0,'CNY_CENT','FORBIDDEN','当前账号无权查看薪酬金额，成本与单人明细均不展示。','19faea80fb42cc77c89fccdea11c38c3789c45d879450230b1ebd94cf746256d','44a5038f17d984d910a0d13389c59044d758c54242ffd7b3be2046f10d489126','{\"item_ids\": []}','2026-12-30 23:09:53','2026-12-30 23:09:53','2026-12-30 23:09:53'),(77,'recruitment_funnel','2026-12-31',0,'PERSON','AVAILABLE',NULL,'6a3e7b1b4b932ad21ae23b92e3cf4dcc0dd104ee66d6fb4f1dd1993b4e6bbfe2','42ac09284b20a78dfc766f91908c2d4e2b1ddb21ef687c030ba43661ac63bde2','{\"item_ids\": []}','2026-12-30 23:09:53','2026-12-30 23:09:53','2026-12-30 23:09:53'),(78,'headcount','2026-12-31',18,'PERSON','AVAILABLE',NULL,'4e824eac1dd5ad196d424e16512dc1380912cddac51c86ebeeac3a1cd313ddfa','e172f0900a5b9cb9a13ccc5ff705a3ec92e8f8fee9b8f4050b7487bb1abbde51','{\"item_ids\": [\"1\", \"2\", \"3\", \"4\", \"5\", \"6\", \"1001\", \"1002\", \"1003\", \"1004\", \"1005\", \"1006\", \"1007\", \"1008\", \"1009\", \"1010\", \"1011\", \"1012\"]}','2026-12-30 23:09:55','2026-12-30 23:09:55','2026-12-30 23:09:55'),(79,'probation','2026-12-31',1,'PERSON','AVAILABLE',NULL,'0b990f83d6f9c87da96d06df2875240e0ab4c40407abf0119a92957714a6bc97','07f8a521ee8a6436a96e4dd7e2f5ede75a0e75075ec76c69b1c467c7c5b5c762','{\"item_ids\": [\"1012\"]}','2026-12-30 23:09:55','2026-12-30 23:09:55','2026-12-30 23:09:55'),(80,'contract_expiring','2026-12-31',0,'CONTRACT','AVAILABLE',NULL,'96a91b97cbeb55d6d2e61ef631fcceaa61c9c968928c388c24595e6c4c620dff','b06b78638bd1377f82cc2dd8d9acef8d8a68eade8a36cca773c732c869c50309','{\"item_ids\": []}','2026-12-30 23:09:55','2026-12-30 23:09:55','2026-12-30 23:09:55'),(81,'pending_approvals','2026-12-31',0,'ITEM','AVAILABLE',NULL,'f8946fefbff241f0ce2e6549918f96a96c8bd63e7bad2f777c6736b866faff40','53d70b86020ef1c1acfca47b3d071684791cad718ec07d7b3d9c9e940415bf89','{\"item_ids\": []}','2026-12-30 23:09:55','2026-12-30 23:09:55','2026-12-30 23:09:55'),(82,'leave_liability','2026-12-31',96000,'MINUTE','AVAILABLE',NULL,'cfc863f2ed64e451991309464d042fb9f93f99c4c7c18ff275faf269e1df7a50','ca16e5e1a4a576cae262bee5282d1df1f0b573a20e6622291f7a9db5b27ee8be','{\"item_ids\": [\"1:1\", \"2:1\", \"3:1\", \"4:1\", \"5:1\", \"6:1\", \"1001:1\", \"1002:1\", \"1003:1\", \"1004:1\", \"1005:1\", \"1006:1\", \"1007:1\", \"1008:1\", \"1009:1\", \"1010:1\", \"1011:1\"]}','2026-12-30 23:09:55','2026-12-30 23:09:55','2026-12-30 23:09:55'),(83,'payroll_cost_by_entity','2026-12-31',0,'CNY_CENT','FORBIDDEN','当前账号无权查看薪酬金额，成本与单人明细均不展示。','19faea80fb42cc77c89fccdea11c38c3789c45d879450230b1ebd94cf746256d','7dca8e90daebb1843652fc816b89ce2a2efafe5df4de9219d61959ab43a82542','{\"item_ids\": []}','2026-12-30 23:09:55','2026-12-30 23:09:55','2026-12-30 23:09:55'),(84,'recruitment_funnel','2026-12-31',0,'PERSON','AVAILABLE',NULL,'6a3e7b1b4b932ad21ae23b92e3cf4dcc0dd104ee66d6fb4f1dd1993b4e6bbfe2','3687ceb7aaf24d6f3ec188edcef8528fa8c1596220f212a69940fa90a92ac7ce','{\"item_ids\": []}','2026-12-30 23:09:55','2026-12-30 23:09:55','2026-12-30 23:09:55'),(85,'headcount','2026-12-31',18,'PERSON','AVAILABLE',NULL,'4e824eac1dd5ad196d424e16512dc1380912cddac51c86ebeeac3a1cd313ddfa','92c61da04d561c20d5fc9f6407036af44c469da2eaf561c64b9791c48cabcc4f','{\"item_ids\": [\"1\", \"2\", \"3\", \"4\", \"5\", \"6\", \"1001\", \"1002\", \"1003\", \"1004\", \"1005\", \"1006\", \"1007\", \"1008\", \"1009\", \"1010\", \"1011\", \"1012\"]}','2026-12-30 23:09:56','2026-12-30 23:09:56','2026-12-30 23:09:56'),(86,'probation','2026-12-31',1,'PERSON','AVAILABLE',NULL,'0b990f83d6f9c87da96d06df2875240e0ab4c40407abf0119a92957714a6bc97','5a73ea87096fb42c7b1f4323804722ad5f37c29b4642029ec8683be0b6995bf1','{\"item_ids\": [\"1012\"]}','2026-12-30 23:09:56','2026-12-30 23:09:56','2026-12-30 23:09:56'),(87,'contract_expiring','2026-12-31',0,'CONTRACT','AVAILABLE',NULL,'96a91b97cbeb55d6d2e61ef631fcceaa61c9c968928c388c24595e6c4c620dff','9bd7c9404b022385172b9c585cf69780cefba3052b45db73e43131ae8022233e','{\"item_ids\": []}','2026-12-30 23:09:56','2026-12-30 23:09:56','2026-12-30 23:09:56'),(88,'pending_approvals','2026-12-31',0,'ITEM','AVAILABLE',NULL,'f8946fefbff241f0ce2e6549918f96a96c8bd63e7bad2f777c6736b866faff40','5814677ca5f6e63ea14af75796221aea870ccb3f20b1e2ea3e71a1a47634532c','{\"item_ids\": []}','2026-12-30 23:09:56','2026-12-30 23:09:56','2026-12-30 23:09:56'),(89,'leave_liability','2026-12-31',96000,'MINUTE','AVAILABLE',NULL,'cfc863f2ed64e451991309464d042fb9f93f99c4c7c18ff275faf269e1df7a50','f476184aa30075e95f98bd3a79935aa4bb9d063195d31f75c35fce5c494a90d0','{\"item_ids\": [\"1:1\", \"2:1\", \"3:1\", \"4:1\", \"5:1\", \"6:1\", \"1001:1\", \"1002:1\", \"1003:1\", \"1004:1\", \"1005:1\", \"1006:1\", \"1007:1\", \"1008:1\", \"1009:1\", \"1010:1\", \"1011:1\"]}','2026-12-30 23:09:56','2026-12-30 23:09:56','2026-12-30 23:09:56'),(90,'payroll_cost_by_entity','2026-12-31',0,'CNY_CENT','FORBIDDEN','当前账号无权查看薪酬金额，成本与单人明细均不展示。','19faea80fb42cc77c89fccdea11c38c3789c45d879450230b1ebd94cf746256d','3bfec7c06dac79b3fb0ab3098302aad5e62c9d649a7807ec56f6ed5356c089cf','{\"item_ids\": []}','2026-12-30 23:09:56','2026-12-30 23:09:56','2026-12-30 23:09:56'),(91,'recruitment_funnel','2026-12-31',0,'PERSON','AVAILABLE',NULL,'6a3e7b1b4b932ad21ae23b92e3cf4dcc0dd104ee66d6fb4f1dd1993b4e6bbfe2','d62ed24b4c52ef11d90822c40dac196f69887780775488495aa93fad9787abe1','{\"item_ids\": []}','2026-12-30 23:09:56','2026-12-30 23:09:56','2026-12-30 23:09:56'),(120,'headcount','2026-12-31',18,'PERSON','AVAILABLE',NULL,'4e824eac1dd5ad196d424e16512dc1380912cddac51c86ebeeac3a1cd313ddfa','9dc0bb9b59f0cb6086bd74f15228f280cf5fe791852124fc89a327dfcc6e2a74','{\"item_ids\": [\"1\", \"2\", \"3\", \"4\", \"5\", \"6\", \"1001\", \"1002\", \"1003\", \"1004\", \"1005\", \"1006\", \"1007\", \"1008\", \"1009\", \"1010\", \"1011\", \"1012\"]}','2026-12-30 23:14:03','2026-12-30 23:14:03','2026-12-30 23:14:03'),(121,'probation','2026-12-31',1,'PERSON','AVAILABLE',NULL,'0b990f83d6f9c87da96d06df2875240e0ab4c40407abf0119a92957714a6bc97','ceed5f2a069b8259546bb9de18b6e3797738daf4045ee4d4767b1d65a154ae44','{\"item_ids\": [\"1012\"]}','2026-12-30 23:14:03','2026-12-30 23:14:03','2026-12-30 23:14:03'),(122,'contract_expiring','2026-12-31',0,'CONTRACT','AVAILABLE',NULL,'96a91b97cbeb55d6d2e61ef631fcceaa61c9c968928c388c24595e6c4c620dff','86a7a82e109e192e693c82efbaa6fc871717d41e8e8b2eef7c2aa3af19ad9307','{\"item_ids\": []}','2026-12-30 23:14:03','2026-12-30 23:14:03','2026-12-30 23:14:03'),(123,'pending_approvals','2026-12-31',0,'ITEM','AVAILABLE',NULL,'f8946fefbff241f0ce2e6549918f96a96c8bd63e7bad2f777c6736b866faff40','8d73a40b5c222cac331c543a5a8814f7fe6d594921898df4743ad1b7f57b4323','{\"item_ids\": []}','2026-12-30 23:14:03','2026-12-30 23:14:03','2026-12-30 23:14:03'),(124,'leave_liability','2026-12-31',96000,'MINUTE','AVAILABLE',NULL,'cfc863f2ed64e451991309464d042fb9f93f99c4c7c18ff275faf269e1df7a50','fa246c815e71e1568652716ca0a8ea917096a9d0c22e3f2468bfe7b908690bf0','{\"item_ids\": [\"1:1\", \"2:1\", \"3:1\", \"4:1\", \"5:1\", \"6:1\", \"1001:1\", \"1002:1\", \"1003:1\", \"1004:1\", \"1005:1\", \"1006:1\", \"1007:1\", \"1008:1\", \"1009:1\", \"1010:1\", \"1011:1\"]}','2026-12-30 23:14:03','2026-12-30 23:14:03','2026-12-30 23:14:03'),(125,'payroll_cost_by_entity','2026-12-31',0,'CNY_CENT','FORBIDDEN','当前账号无权查看薪酬金额，成本与单人明细均不展示。','19faea80fb42cc77c89fccdea11c38c3789c45d879450230b1ebd94cf746256d','75f16935ad4e6d8810a042edb5944ec056ed172ff88a88997bd1566a261167d8','{\"item_ids\": []}','2026-12-30 23:14:03','2026-12-30 23:14:03','2026-12-30 23:14:03'),(126,'recruitment_funnel','2026-12-31',0,'PERSON','AVAILABLE',NULL,'6a3e7b1b4b932ad21ae23b92e3cf4dcc0dd104ee66d6fb4f1dd1993b4e6bbfe2','7a19ac839b0681884b193719e0e678b530a0e0b8281746440816f932b10288f2','{\"item_ids\": []}','2026-12-30 23:14:03','2026-12-30 23:14:03','2026-12-30 23:14:03');
/*!40000 ALTER TABLE `dashboard_snapshots` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `decisions`
--

DROP TABLE IF EXISTS `decisions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `decisions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `case_id` bigint unsigned NOT NULL,
  `node_key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `actor_user_id` bigint unsigned NOT NULL,
  `decision_seq` int unsigned NOT NULL,
  `action` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `comment` text COLLATE utf8mb4_unicode_ci,
  `actor_snapshot_json` json NOT NULL,
  `template_version` int unsigned NOT NULL,
  `evidence_hash` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `decided_at` timestamp NOT NULL,
  `request_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `decision_actor_seq_unique` (`case_id`,`node_key`,`actor_user_id`,`decision_seq`)
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `decisions`
--

LOCK TABLES `decisions` WRITE;
/*!40000 ALTER TABLE `decisions` DISABLE KEYS */;
INSERT INTO `decisions` VALUES (1,1,'hr_review',2,1,'APPROVE','AI_TEST_R38_APPROVE','{\"roles\": [], \"user_id\": 2, \"auth_version\": 1, \"capabilities\": [\"benefit.import\", \"benefit.manage\", \"benefit.read\", \"engagement.notice.export\", \"engagement.notice.manage\", \"engagement.notice.publish\", \"engagement.notice.read\", \"iam.field.manage\", \"iam.menu.manage\", \"iam.permission.read\", \"iam.scope.manage\", \"iam.session.manage\", \"iam.user.assign-roles\", \"iam.user.create\", \"iam.user.disable\", \"iam.user.manage\", \"iam.user.read\", \"iam.user.reset-password\", \"iam.user.revoke-session\", \"iam.user.update\", \"lifecycle.case.read\", \"lifecycle.checklist.manage\", \"lifecycle.contract.manage\", \"lifecycle.offboard.manage\", \"lifecycle.onboarding.manage\", \"lifecycle.probation.manage\", \"lifecycle.rehire.manage\", \"lifecycle.secondment.manage\", \"lifecycle.terms.manage\", \"lifecycle.transfer.manage\", \"notification.delivery.manage\", \"notification.read\", \"notification.template.manage\", \"org.position.export\", \"org.position.grade.manage\", \"org.position.import\", \"org.position.manage\", \"org.position.qualification.manage\", \"org.position.read\", \"org.position.staff.read\", \"org.tree.read\", \"org.unit.export\", \"org.unit.import\", \"org.unit.manage\", \"org.unit.read\", \"people.assignment.manage\", \"people.contract.amend\", \"people.contract.delete\", \"people.contract.export\", \"people.contract.import\", \"people.contract.manage\", \"people.contract.read\", \"people.contract.restore\", \"people.contract.template.manage\", \"people.contract.terminate\", \"people.document.download\", \"people.document.read\", \"people.employee.archive\", \"people.employee.export\", \"people.employee.import\", \"people.employee.manage\", \"people.employee.read\", \"people.employee.restore\", \"performance.appeal.manage\", \"performance.calibration.manage\", \"performance.cycle.manage\", \"performance.cycle.read\", \"performance.feedback.manage\", \"performance.goal.manage\", \"performance.indicator.manage\", \"performance.report.read\", \"performance.result.publish\", \"performance.review.manage\", \"performance.review.submit\", \"platform.import.job.manage\", \"platform.settings.read\", \"recruitment.board.read\", \"recruitment.budget.read\", \"recruitment.candidate.convert\", \"recruitment.candidate.import\", \"recruitment.candidate.manage\", \"recruitment.candidate.read\", \"recruitment.interview.manage\", \"recruitment.offer.accept\", \"recruitment.offer.manage\", \"recruitment.requisition.export\", \"recruitment.requisition.manage\", \"recruitment.requisition.read\", \"recruitment.talent-pool.manage\", \"reporting.dashboard.read\", \"reporting.definition.manage\", \"reporting.export\", \"reporting.export.read\", \"reporting.report.read\", \"reporting.subscription.manage\", \"system.settings.manage\", \"time.attendance.correct.request\", \"time.attendance.export\", \"time.attendance.import\", \"time.attendance.manage\", \"time.attendance.read\", \"time.attendance.rule.read\", \"time.calendar.manage\", \"time.calendar.read\", \"time.leave.admin\", \"time.leave.import\", \"time.leave.ledger.read\", \"time.leave.policy.manage\", \"time.leave.policy.read\", \"time.leave.read\", \"time.leave.request.on-behalf\", \"time.leave.type.manage\", \"time.overtime.confirm\", \"time.overtime.manage\", \"time.overtime.read\", \"time.overtime.request\", \"time.punch.import\", \"time.shift.read\", \"time.timeoff.read\", \"time.travel.approve\", \"time.travel.expense\", \"time.travel.expense.manage\", \"time.travel.policy.manage\", \"time.travel.policy.read\", \"time.travel.read\", \"time.travel.request\", \"training.completion.manage\", \"training.enrollment.manage\", \"training.plan.manage\", \"training.program.manage\", \"training.program.read\", \"training.record.read\", \"training.report.read\", \"training.session.manage\", \"workflow.case.create\", \"workflow.case.decide\", \"workflow.case.read\", \"workflow.template.manage\"], \"employment_id\": 4, \"is_privileged\": false}',1,'4ae8cd3d8710e85509f9bbda752e8ebc2aaa51b86054da0a5edd6ccaf54d9249','2026-12-30 23:14:28','01MB4KQJMP67E90BS1KF48QVNQ'),(2,2,'hr_review',2,1,'APPROVE','AI_TEST_R38_APPROVE2','{\"roles\": [], \"user_id\": 2, \"auth_version\": 1, \"capabilities\": [\"benefit.import\", \"benefit.manage\", \"benefit.read\", \"engagement.notice.export\", \"engagement.notice.manage\", \"engagement.notice.publish\", \"engagement.notice.read\", \"iam.field.manage\", \"iam.menu.manage\", \"iam.permission.read\", \"iam.scope.manage\", \"iam.session.manage\", \"iam.user.assign-roles\", \"iam.user.create\", \"iam.user.disable\", \"iam.user.manage\", \"iam.user.read\", \"iam.user.reset-password\", \"iam.user.revoke-session\", \"iam.user.update\", \"lifecycle.case.read\", \"lifecycle.checklist.manage\", \"lifecycle.contract.manage\", \"lifecycle.offboard.manage\", \"lifecycle.onboarding.manage\", \"lifecycle.probation.manage\", \"lifecycle.rehire.manage\", \"lifecycle.secondment.manage\", \"lifecycle.terms.manage\", \"lifecycle.transfer.manage\", \"notification.delivery.manage\", \"notification.read\", \"notification.template.manage\", \"org.position.export\", \"org.position.grade.manage\", \"org.position.import\", \"org.position.manage\", \"org.position.qualification.manage\", \"org.position.read\", \"org.position.staff.read\", \"org.tree.read\", \"org.unit.export\", \"org.unit.import\", \"org.unit.manage\", \"org.unit.read\", \"people.assignment.manage\", \"people.contract.amend\", \"people.contract.delete\", \"people.contract.export\", \"people.contract.import\", \"people.contract.manage\", \"people.contract.read\", \"people.contract.restore\", \"people.contract.template.manage\", \"people.contract.terminate\", \"people.document.download\", \"people.document.read\", \"people.employee.archive\", \"people.employee.export\", \"people.employee.import\", \"people.employee.manage\", \"people.employee.read\", \"people.employee.restore\", \"performance.appeal.manage\", \"performance.calibration.manage\", \"performance.cycle.manage\", \"performance.cycle.read\", \"performance.feedback.manage\", \"performance.goal.manage\", \"performance.indicator.manage\", \"performance.report.read\", \"performance.result.publish\", \"performance.review.manage\", \"performance.review.submit\", \"platform.import.job.manage\", \"platform.settings.read\", \"recruitment.board.read\", \"recruitment.budget.read\", \"recruitment.candidate.convert\", \"recruitment.candidate.import\", \"recruitment.candidate.manage\", \"recruitment.candidate.read\", \"recruitment.interview.manage\", \"recruitment.offer.accept\", \"recruitment.offer.manage\", \"recruitment.requisition.export\", \"recruitment.requisition.manage\", \"recruitment.requisition.read\", \"recruitment.talent-pool.manage\", \"reporting.dashboard.read\", \"reporting.definition.manage\", \"reporting.export\", \"reporting.export.read\", \"reporting.report.read\", \"reporting.subscription.manage\", \"system.settings.manage\", \"time.attendance.correct.request\", \"time.attendance.export\", \"time.attendance.import\", \"time.attendance.manage\", \"time.attendance.read\", \"time.attendance.rule.read\", \"time.calendar.manage\", \"time.calendar.read\", \"time.leave.admin\", \"time.leave.import\", \"time.leave.ledger.read\", \"time.leave.policy.manage\", \"time.leave.policy.read\", \"time.leave.read\", \"time.leave.request.on-behalf\", \"time.leave.type.manage\", \"time.overtime.confirm\", \"time.overtime.manage\", \"time.overtime.read\", \"time.overtime.request\", \"time.punch.import\", \"time.shift.read\", \"time.timeoff.read\", \"time.travel.approve\", \"time.travel.expense\", \"time.travel.expense.manage\", \"time.travel.policy.manage\", \"time.travel.policy.read\", \"time.travel.read\", \"time.travel.request\", \"training.completion.manage\", \"training.enrollment.manage\", \"training.plan.manage\", \"training.program.manage\", \"training.program.read\", \"training.record.read\", \"training.report.read\", \"training.session.manage\", \"workflow.case.create\", \"workflow.case.decide\", \"workflow.case.read\", \"workflow.template.manage\"], \"employment_id\": 4, \"is_privileged\": false}',1,'8101ae66ffa9e4721896f8d627fd2414b4e34087fdeb2a1f25165c15ac597ee1','2026-12-30 23:17:06','01MB4KWCK1GAX2E8KZW91Q1P00'),(3,3,'hr_review',2,1,'APPROVE','AI_TEST_R38_APPROVE3','{\"roles\": [], \"user_id\": 2, \"auth_version\": 1, \"capabilities\": [\"benefit.import\", \"benefit.manage\", \"benefit.read\", \"engagement.notice.export\", \"engagement.notice.manage\", \"engagement.notice.publish\", \"engagement.notice.read\", \"iam.field.manage\", \"iam.menu.manage\", \"iam.permission.read\", \"iam.scope.manage\", \"iam.session.manage\", \"iam.user.assign-roles\", \"iam.user.create\", \"iam.user.disable\", \"iam.user.manage\", \"iam.user.read\", \"iam.user.reset-password\", \"iam.user.revoke-session\", \"iam.user.update\", \"lifecycle.case.read\", \"lifecycle.checklist.manage\", \"lifecycle.contract.manage\", \"lifecycle.offboard.manage\", \"lifecycle.onboarding.manage\", \"lifecycle.probation.manage\", \"lifecycle.rehire.manage\", \"lifecycle.secondment.manage\", \"lifecycle.terms.manage\", \"lifecycle.transfer.manage\", \"notification.delivery.manage\", \"notification.read\", \"notification.template.manage\", \"org.position.export\", \"org.position.grade.manage\", \"org.position.import\", \"org.position.manage\", \"org.position.qualification.manage\", \"org.position.read\", \"org.position.staff.read\", \"org.tree.read\", \"org.unit.export\", \"org.unit.import\", \"org.unit.manage\", \"org.unit.read\", \"people.assignment.manage\", \"people.contract.amend\", \"people.contract.delete\", \"people.contract.export\", \"people.contract.import\", \"people.contract.manage\", \"people.contract.read\", \"people.contract.restore\", \"people.contract.template.manage\", \"people.contract.terminate\", \"people.document.download\", \"people.document.read\", \"people.employee.archive\", \"people.employee.export\", \"people.employee.import\", \"people.employee.manage\", \"people.employee.read\", \"people.employee.restore\", \"performance.appeal.manage\", \"performance.calibration.manage\", \"performance.cycle.manage\", \"performance.cycle.read\", \"performance.feedback.manage\", \"performance.goal.manage\", \"performance.indicator.manage\", \"performance.report.read\", \"performance.result.publish\", \"performance.review.manage\", \"performance.review.submit\", \"platform.import.job.manage\", \"platform.settings.read\", \"recruitment.board.read\", \"recruitment.budget.read\", \"recruitment.candidate.convert\", \"recruitment.candidate.import\", \"recruitment.candidate.manage\", \"recruitment.candidate.read\", \"recruitment.interview.manage\", \"recruitment.offer.accept\", \"recruitment.offer.manage\", \"recruitment.requisition.export\", \"recruitment.requisition.manage\", \"recruitment.requisition.read\", \"recruitment.talent-pool.manage\", \"reporting.dashboard.read\", \"reporting.definition.manage\", \"reporting.export\", \"reporting.export.read\", \"reporting.report.read\", \"reporting.subscription.manage\", \"system.settings.manage\", \"time.attendance.correct.request\", \"time.attendance.export\", \"time.attendance.import\", \"time.attendance.manage\", \"time.attendance.read\", \"time.attendance.rule.read\", \"time.calendar.manage\", \"time.calendar.read\", \"time.leave.admin\", \"time.leave.import\", \"time.leave.ledger.read\", \"time.leave.policy.manage\", \"time.leave.policy.read\", \"time.leave.read\", \"time.leave.request.on-behalf\", \"time.leave.type.manage\", \"time.overtime.confirm\", \"time.overtime.manage\", \"time.overtime.read\", \"time.overtime.request\", \"time.punch.import\", \"time.shift.read\", \"time.timeoff.read\", \"time.travel.approve\", \"time.travel.expense\", \"time.travel.expense.manage\", \"time.travel.policy.manage\", \"time.travel.policy.read\", \"time.travel.read\", \"time.travel.request\", \"training.completion.manage\", \"training.enrollment.manage\", \"training.plan.manage\", \"training.program.manage\", \"training.program.read\", \"training.record.read\", \"training.report.read\", \"training.session.manage\", \"workflow.case.create\", \"workflow.case.decide\", \"workflow.case.read\", \"workflow.template.manage\"], \"employment_id\": 4, \"is_privileged\": false}',1,'ef238601bcefcaed28a0761e2b259244396e915a1f57dd5cf96d4d75af51afaf','2026-12-30 23:20:45','01MB4M32WB7AXX8CBC86PPH084'),(4,4,'hr_review',2,1,'APPROVE','AI_TEST_R38_APPROVE4','{\"roles\": [], \"user_id\": 2, \"auth_version\": 1, \"capabilities\": [\"benefit.import\", \"benefit.manage\", \"benefit.read\", \"engagement.notice.export\", \"engagement.notice.manage\", \"engagement.notice.publish\", \"engagement.notice.read\", \"iam.field.manage\", \"iam.menu.manage\", \"iam.permission.read\", \"iam.scope.manage\", \"iam.session.manage\", \"iam.user.assign-roles\", \"iam.user.create\", \"iam.user.disable\", \"iam.user.manage\", \"iam.user.read\", \"iam.user.reset-password\", \"iam.user.revoke-session\", \"iam.user.update\", \"lifecycle.case.read\", \"lifecycle.checklist.manage\", \"lifecycle.contract.manage\", \"lifecycle.offboard.manage\", \"lifecycle.onboarding.manage\", \"lifecycle.probation.manage\", \"lifecycle.rehire.manage\", \"lifecycle.secondment.manage\", \"lifecycle.terms.manage\", \"lifecycle.transfer.manage\", \"notification.delivery.manage\", \"notification.read\", \"notification.template.manage\", \"org.position.export\", \"org.position.grade.manage\", \"org.position.import\", \"org.position.manage\", \"org.position.qualification.manage\", \"org.position.read\", \"org.position.staff.read\", \"org.tree.read\", \"org.unit.export\", \"org.unit.import\", \"org.unit.manage\", \"org.unit.read\", \"people.assignment.manage\", \"people.contract.amend\", \"people.contract.delete\", \"people.contract.export\", \"people.contract.import\", \"people.contract.manage\", \"people.contract.read\", \"people.contract.restore\", \"people.contract.template.manage\", \"people.contract.terminate\", \"people.document.download\", \"people.document.read\", \"people.employee.archive\", \"people.employee.export\", \"people.employee.import\", \"people.employee.manage\", \"people.employee.read\", \"people.employee.restore\", \"performance.appeal.manage\", \"performance.calibration.manage\", \"performance.cycle.manage\", \"performance.cycle.read\", \"performance.feedback.manage\", \"performance.goal.manage\", \"performance.indicator.manage\", \"performance.report.read\", \"performance.result.publish\", \"performance.review.manage\", \"performance.review.submit\", \"platform.import.job.manage\", \"platform.settings.read\", \"recruitment.board.read\", \"recruitment.budget.read\", \"recruitment.candidate.convert\", \"recruitment.candidate.import\", \"recruitment.candidate.manage\", \"recruitment.candidate.read\", \"recruitment.interview.manage\", \"recruitment.offer.accept\", \"recruitment.offer.manage\", \"recruitment.requisition.export\", \"recruitment.requisition.manage\", \"recruitment.requisition.read\", \"recruitment.talent-pool.manage\", \"reporting.dashboard.read\", \"reporting.definition.manage\", \"reporting.export\", \"reporting.export.read\", \"reporting.report.read\", \"reporting.subscription.manage\", \"system.settings.manage\", \"time.attendance.correct.request\", \"time.attendance.export\", \"time.attendance.import\", \"time.attendance.manage\", \"time.attendance.read\", \"time.attendance.rule.read\", \"time.calendar.manage\", \"time.calendar.read\", \"time.leave.admin\", \"time.leave.import\", \"time.leave.ledger.read\", \"time.leave.policy.manage\", \"time.leave.policy.read\", \"time.leave.read\", \"time.leave.request.on-behalf\", \"time.leave.type.manage\", \"time.overtime.confirm\", \"time.overtime.manage\", \"time.overtime.read\", \"time.overtime.request\", \"time.punch.import\", \"time.shift.read\", \"time.timeoff.read\", \"time.travel.approve\", \"time.travel.expense\", \"time.travel.expense.manage\", \"time.travel.policy.manage\", \"time.travel.policy.read\", \"time.travel.read\", \"time.travel.request\", \"training.completion.manage\", \"training.enrollment.manage\", \"training.plan.manage\", \"training.program.manage\", \"training.program.read\", \"training.record.read\", \"training.report.read\", \"training.session.manage\", \"workflow.case.create\", \"workflow.case.decide\", \"workflow.case.read\", \"workflow.template.manage\"], \"employment_id\": 4, \"is_privileged\": false}',1,'904fd9123f9bff7110c4a30a608f0f34a87ef772032d9781af9d7ba351c37cfe','2026-12-30 23:21:04','01MB4M3MQV7X9DSJTSXB8J2A41'),(5,5,'hr_review',2,1,'APPROVE','AI_TEST_R38_APPROVE5','{\"roles\": [], \"user_id\": 2, \"auth_version\": 1, \"capabilities\": [\"benefit.import\", \"benefit.manage\", \"benefit.read\", \"engagement.notice.export\", \"engagement.notice.manage\", \"engagement.notice.publish\", \"engagement.notice.read\", \"iam.field.manage\", \"iam.menu.manage\", \"iam.permission.read\", \"iam.scope.manage\", \"iam.session.manage\", \"iam.user.assign-roles\", \"iam.user.create\", \"iam.user.disable\", \"iam.user.manage\", \"iam.user.read\", \"iam.user.reset-password\", \"iam.user.revoke-session\", \"iam.user.update\", \"lifecycle.case.read\", \"lifecycle.checklist.manage\", \"lifecycle.contract.manage\", \"lifecycle.offboard.manage\", \"lifecycle.onboarding.manage\", \"lifecycle.probation.manage\", \"lifecycle.rehire.manage\", \"lifecycle.secondment.manage\", \"lifecycle.terms.manage\", \"lifecycle.transfer.manage\", \"notification.delivery.manage\", \"notification.read\", \"notification.template.manage\", \"org.position.export\", \"org.position.grade.manage\", \"org.position.import\", \"org.position.manage\", \"org.position.qualification.manage\", \"org.position.read\", \"org.position.staff.read\", \"org.tree.read\", \"org.unit.export\", \"org.unit.import\", \"org.unit.manage\", \"org.unit.read\", \"people.assignment.manage\", \"people.contract.amend\", \"people.contract.delete\", \"people.contract.export\", \"people.contract.import\", \"people.contract.manage\", \"people.contract.read\", \"people.contract.restore\", \"people.contract.template.manage\", \"people.contract.terminate\", \"people.document.download\", \"people.document.read\", \"people.employee.archive\", \"people.employee.export\", \"people.employee.import\", \"people.employee.manage\", \"people.employee.read\", \"people.employee.restore\", \"performance.appeal.manage\", \"performance.calibration.manage\", \"performance.cycle.manage\", \"performance.cycle.read\", \"performance.feedback.manage\", \"performance.goal.manage\", \"performance.indicator.manage\", \"performance.report.read\", \"performance.result.publish\", \"performance.review.manage\", \"performance.review.submit\", \"platform.import.job.manage\", \"platform.settings.read\", \"recruitment.board.read\", \"recruitment.budget.read\", \"recruitment.candidate.convert\", \"recruitment.candidate.import\", \"recruitment.candidate.manage\", \"recruitment.candidate.read\", \"recruitment.interview.manage\", \"recruitment.offer.accept\", \"recruitment.offer.manage\", \"recruitment.requisition.export\", \"recruitment.requisition.manage\", \"recruitment.requisition.read\", \"recruitment.talent-pool.manage\", \"reporting.dashboard.read\", \"reporting.definition.manage\", \"reporting.export\", \"reporting.export.read\", \"reporting.report.read\", \"reporting.subscription.manage\", \"system.settings.manage\", \"time.attendance.correct.request\", \"time.attendance.export\", \"time.attendance.import\", \"time.attendance.manage\", \"time.attendance.read\", \"time.attendance.rule.read\", \"time.calendar.manage\", \"time.calendar.read\", \"time.leave.admin\", \"time.leave.import\", \"time.leave.ledger.read\", \"time.leave.policy.manage\", \"time.leave.policy.read\", \"time.leave.read\", \"time.leave.request.on-behalf\", \"time.leave.type.manage\", \"time.overtime.confirm\", \"time.overtime.manage\", \"time.overtime.read\", \"time.overtime.request\", \"time.punch.import\", \"time.shift.read\", \"time.timeoff.read\", \"time.travel.approve\", \"time.travel.expense\", \"time.travel.expense.manage\", \"time.travel.policy.manage\", \"time.travel.policy.read\", \"time.travel.read\", \"time.travel.request\", \"training.completion.manage\", \"training.enrollment.manage\", \"training.plan.manage\", \"training.program.manage\", \"training.program.read\", \"training.record.read\", \"training.report.read\", \"training.session.manage\", \"workflow.case.create\", \"workflow.case.decide\", \"workflow.case.read\", \"workflow.template.manage\"], \"employment_id\": 4, \"is_privileged\": false}',1,'248c93331bcc84cb5630d01b15dcc442b087fa3025039cb749816f9e5cb2babb','2026-12-30 23:21:54','01MB4M55XDMVBJT217GHEHHF3V'),(6,6,'hr_review',2,1,'APPROVE','AI_TEST_R38_APPROVE6','{\"roles\": [], \"user_id\": 2, \"auth_version\": 1, \"capabilities\": [\"benefit.import\", \"benefit.manage\", \"benefit.read\", \"engagement.notice.export\", \"engagement.notice.manage\", \"engagement.notice.publish\", \"engagement.notice.read\", \"iam.field.manage\", \"iam.menu.manage\", \"iam.permission.read\", \"iam.scope.manage\", \"iam.session.manage\", \"iam.user.assign-roles\", \"iam.user.create\", \"iam.user.disable\", \"iam.user.manage\", \"iam.user.read\", \"iam.user.reset-password\", \"iam.user.revoke-session\", \"iam.user.update\", \"lifecycle.case.read\", \"lifecycle.checklist.manage\", \"lifecycle.contract.manage\", \"lifecycle.offboard.manage\", \"lifecycle.onboarding.manage\", \"lifecycle.probation.manage\", \"lifecycle.rehire.manage\", \"lifecycle.secondment.manage\", \"lifecycle.terms.manage\", \"lifecycle.transfer.manage\", \"notification.delivery.manage\", \"notification.read\", \"notification.template.manage\", \"org.position.export\", \"org.position.grade.manage\", \"org.position.import\", \"org.position.manage\", \"org.position.qualification.manage\", \"org.position.read\", \"org.position.staff.read\", \"org.tree.read\", \"org.unit.export\", \"org.unit.import\", \"org.unit.manage\", \"org.unit.read\", \"people.assignment.manage\", \"people.contract.amend\", \"people.contract.delete\", \"people.contract.export\", \"people.contract.import\", \"people.contract.manage\", \"people.contract.read\", \"people.contract.restore\", \"people.contract.template.manage\", \"people.contract.terminate\", \"people.document.download\", \"people.document.read\", \"people.employee.archive\", \"people.employee.export\", \"people.employee.import\", \"people.employee.manage\", \"people.employee.read\", \"people.employee.restore\", \"performance.appeal.manage\", \"performance.calibration.manage\", \"performance.cycle.manage\", \"performance.cycle.read\", \"performance.feedback.manage\", \"performance.goal.manage\", \"performance.indicator.manage\", \"performance.report.read\", \"performance.result.publish\", \"performance.review.manage\", \"performance.review.submit\", \"platform.import.job.manage\", \"platform.settings.read\", \"recruitment.board.read\", \"recruitment.budget.read\", \"recruitment.candidate.convert\", \"recruitment.candidate.import\", \"recruitment.candidate.manage\", \"recruitment.candidate.read\", \"recruitment.interview.manage\", \"recruitment.offer.accept\", \"recruitment.offer.manage\", \"recruitment.requisition.export\", \"recruitment.requisition.manage\", \"recruitment.requisition.read\", \"recruitment.talent-pool.manage\", \"reporting.dashboard.read\", \"reporting.definition.manage\", \"reporting.export\", \"reporting.export.read\", \"reporting.report.read\", \"reporting.subscription.manage\", \"system.settings.manage\", \"time.attendance.correct.request\", \"time.attendance.export\", \"time.attendance.import\", \"time.attendance.manage\", \"time.attendance.read\", \"time.attendance.rule.read\", \"time.calendar.manage\", \"time.calendar.read\", \"time.leave.admin\", \"time.leave.import\", \"time.leave.ledger.read\", \"time.leave.policy.manage\", \"time.leave.policy.read\", \"time.leave.read\", \"time.leave.request.on-behalf\", \"time.leave.type.manage\", \"time.overtime.confirm\", \"time.overtime.manage\", \"time.overtime.read\", \"time.overtime.request\", \"time.punch.import\", \"time.shift.read\", \"time.timeoff.read\", \"time.travel.approve\", \"time.travel.expense\", \"time.travel.expense.manage\", \"time.travel.policy.manage\", \"time.travel.policy.read\", \"time.travel.read\", \"time.travel.request\", \"training.completion.manage\", \"training.enrollment.manage\", \"training.plan.manage\", \"training.program.manage\", \"training.program.read\", \"training.record.read\", \"training.report.read\", \"training.session.manage\", \"workflow.case.create\", \"workflow.case.decide\", \"workflow.case.read\", \"workflow.template.manage\"], \"employment_id\": 4, \"is_privileged\": false}',1,'554c94004abaa691bc9d36ebfdfd64e59f13ab04e128291f6244015e42cfefa1','2026-12-30 23:22:10','01MB4M5N8C6W9MRJ89F9A9682G'),(7,7,'hr_review',2,1,'APPROVE','AI_TEST_R38_APPROVE7','{\"roles\": [], \"user_id\": 2, \"auth_version\": 1, \"capabilities\": [\"benefit.import\", \"benefit.manage\", \"benefit.read\", \"engagement.notice.export\", \"engagement.notice.manage\", \"engagement.notice.publish\", \"engagement.notice.read\", \"iam.field.manage\", \"iam.menu.manage\", \"iam.permission.read\", \"iam.scope.manage\", \"iam.session.manage\", \"iam.user.assign-roles\", \"iam.user.create\", \"iam.user.disable\", \"iam.user.manage\", \"iam.user.read\", \"iam.user.reset-password\", \"iam.user.revoke-session\", \"iam.user.update\", \"lifecycle.case.read\", \"lifecycle.checklist.manage\", \"lifecycle.contract.manage\", \"lifecycle.offboard.manage\", \"lifecycle.onboarding.manage\", \"lifecycle.probation.manage\", \"lifecycle.rehire.manage\", \"lifecycle.secondment.manage\", \"lifecycle.terms.manage\", \"lifecycle.transfer.manage\", \"notification.delivery.manage\", \"notification.read\", \"notification.template.manage\", \"org.position.export\", \"org.position.grade.manage\", \"org.position.import\", \"org.position.manage\", \"org.position.qualification.manage\", \"org.position.read\", \"org.position.staff.read\", \"org.tree.read\", \"org.unit.export\", \"org.unit.import\", \"org.unit.manage\", \"org.unit.read\", \"people.assignment.manage\", \"people.contract.amend\", \"people.contract.delete\", \"people.contract.export\", \"people.contract.import\", \"people.contract.manage\", \"people.contract.read\", \"people.contract.restore\", \"people.contract.template.manage\", \"people.contract.terminate\", \"people.document.download\", \"people.document.read\", \"people.employee.archive\", \"people.employee.export\", \"people.employee.import\", \"people.employee.manage\", \"people.employee.read\", \"people.employee.restore\", \"performance.appeal.manage\", \"performance.calibration.manage\", \"performance.cycle.manage\", \"performance.cycle.read\", \"performance.feedback.manage\", \"performance.goal.manage\", \"performance.indicator.manage\", \"performance.report.read\", \"performance.result.publish\", \"performance.review.manage\", \"performance.review.submit\", \"platform.import.job.manage\", \"platform.settings.read\", \"recruitment.board.read\", \"recruitment.budget.read\", \"recruitment.candidate.convert\", \"recruitment.candidate.import\", \"recruitment.candidate.manage\", \"recruitment.candidate.read\", \"recruitment.interview.manage\", \"recruitment.offer.accept\", \"recruitment.offer.manage\", \"recruitment.requisition.export\", \"recruitment.requisition.manage\", \"recruitment.requisition.read\", \"recruitment.talent-pool.manage\", \"reporting.dashboard.read\", \"reporting.definition.manage\", \"reporting.export\", \"reporting.export.read\", \"reporting.report.read\", \"reporting.subscription.manage\", \"system.settings.manage\", \"time.attendance.correct.request\", \"time.attendance.export\", \"time.attendance.import\", \"time.attendance.manage\", \"time.attendance.read\", \"time.attendance.rule.read\", \"time.calendar.manage\", \"time.calendar.read\", \"time.leave.admin\", \"time.leave.import\", \"time.leave.ledger.read\", \"time.leave.policy.manage\", \"time.leave.policy.read\", \"time.leave.read\", \"time.leave.request.on-behalf\", \"time.leave.type.manage\", \"time.overtime.confirm\", \"time.overtime.manage\", \"time.overtime.read\", \"time.overtime.request\", \"time.punch.import\", \"time.shift.read\", \"time.timeoff.read\", \"time.travel.approve\", \"time.travel.expense\", \"time.travel.expense.manage\", \"time.travel.policy.manage\", \"time.travel.policy.read\", \"time.travel.read\", \"time.travel.request\", \"training.completion.manage\", \"training.enrollment.manage\", \"training.plan.manage\", \"training.program.manage\", \"training.program.read\", \"training.record.read\", \"training.report.read\", \"training.session.manage\", \"workflow.case.create\", \"workflow.case.decide\", \"workflow.case.read\", \"workflow.template.manage\"], \"employment_id\": 4, \"is_privileged\": false}',1,'c517ed284793fe3bd1518714922ad92224d6eb5c7ce5ddc7fe4bae1e8a9eef93','2026-12-30 23:23:21','01MB4M7V035655SXBX8TCJW1TR');
/*!40000 ALTER TABLE `decisions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `demo_datasets`
--

DROP TABLE IF EXISTS `demo_datasets`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `demo_datasets` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `dataset` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mode` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `populated_json` json NOT NULL,
  `deferred_json` json NOT NULL,
  `fixture_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `seeded_at` timestamp NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `demo_datasets_dataset_unique` (`dataset`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `demo_datasets`
--

LOCK TABLES `demo_datasets` WRITE;
/*!40000 ALTER TABLE `demo_datasets` DISABLE KEYS */;
INSERT INTO `demo_datasets` VALUES (1,'demo','READY','LIVE','{\"terms\": {\"mode\": \"LIVE\", \"run_id\": 4, \"status\": \"APPLIED\", \"rows_read\": 12, \"rows_created\": 12, \"rows_skipped\": 0, \"rows_updated\": 0}, \"people\": {\"mode\": \"LIVE\", \"run_id\": 2, \"status\": \"APPLIED\", \"rows_read\": 12, \"rows_created\": 12, \"rows_skipped\": 0, \"rows_updated\": 0}, \"assignments\": {\"mode\": \"LIVE\", \"run_id\": 3, \"status\": \"APPLIED\", \"rows_read\": 12, \"rows_created\": 12, \"rows_skipped\": 0, \"rows_updated\": 0}, \"payroll_ytd\": {\"mode\": \"LIVE\", \"run_id\": 6, \"status\": \"APPLIED\", \"rows_read\": 12, \"rows_created\": 12, \"rows_skipped\": 0, \"rows_updated\": 0}, \"organizations\": {\"mode\": \"LIVE\", \"run_id\": 1, \"status\": \"APPLIED\", \"rows_read\": 8, \"rows_created\": 4, \"rows_skipped\": 1, \"rows_updated\": 3}, \"leave_openings\": {\"mode\": \"LIVE\", \"run_id\": 5, \"status\": \"APPLIED\", \"rows_read\": 12, \"rows_created\": 12, \"rows_skipped\": 0, \"rows_updated\": 0}}','[]','97edfe77621569b4d74d134ff67a27b74b8a52f9beebf398762e37ed3c97f891','2026-12-30 22:55:24','2026-12-30 22:55:24','2026-12-30 22:55:24');
/*!40000 ALTER TABLE `demo_datasets` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `documents`
--

DROP TABLE IF EXISTS `documents`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `documents` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `owner_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `owner_id` bigint unsigned NOT NULL,
  `category` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `file_object_id` bigint unsigned NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `signed_at` datetime(6) DEFAULT NULL,
  `sha256` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `expires_at` date DEFAULT NULL,
  `retention_class` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `legal_hold` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `documents_owner_category_version_unique` (`owner_type`,`owner_id`,`category`,`version`),
  KEY `documents_file_object_id_index` (`file_object_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `documents`
--

LOCK TABLES `documents` WRITE;
/*!40000 ALTER TABLE `documents` DISABLE KEYS */;
/*!40000 ALTER TABLE `documents` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `effects`
--

DROP TABLE IF EXISTS `effects`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `effects` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `case_id` bigint unsigned NOT NULL,
  `decision_id` bigint unsigned DEFAULT NULL,
  `effect_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `aggregate_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `aggregate_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `effect_seq` int unsigned NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `scheduled_for` date DEFAULT NULL,
  `applied_at` timestamp NULL DEFAULT NULL,
  `failed_at` timestamp NULL DEFAULT NULL,
  `failure_reason` text COLLATE utf8mb4_unicode_ci,
  `attempts` int unsigned NOT NULL DEFAULT '0',
  `reversal_of_id` bigint unsigned DEFAULT NULL,
  `payload_json` json DEFAULT NULL,
  `requires_escalation` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `effect_aggregate_seq_unique` (`effect_type`,`aggregate_id`,`effect_seq`),
  UNIQUE KEY `effects_reversal_of_unique` (`reversal_of_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `effects`
--

LOCK TABLES `effects` WRITE;
/*!40000 ALTER TABLE `effects` DISABLE KEYS */;
/*!40000 ALTER TABLE `effects` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_certificates`
--

DROP TABLE IF EXISTS `employee_certificates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_certificates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `certificate_type` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `certificate_no` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `issuer` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `issued_on` date DEFAULT NULL,
  `expires_on` date DEFAULT NULL,
  `document_id` bigint unsigned DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `superseded_at` datetime(6) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `retirement_effective_on` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `employee_certificates_employment_id_index` (`employment_id`),
  KEY `employee_certificates_superseded_at_index` (`superseded_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_certificates`
--

LOCK TABLES `employee_certificates` WRITE;
/*!40000 ALTER TABLE `employee_certificates` DISABLE KEYS */;
/*!40000 ALTER TABLE `employee_certificates` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_change_requests`
--

DROP TABLE IF EXISTS `employee_change_requests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_change_requests` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `requested_by` bigint unsigned NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `diff_json` json NOT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `case_id` bigint unsigned DEFAULT NULL,
  `submitted_at` datetime(6) DEFAULT NULL,
  `decided_at` datetime(6) DEFAULT NULL,
  `decided_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `effect_status` varchar(24) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `employee_change_requests_employment_id_index` (`employment_id`),
  KEY `employee_change_requests_requested_by_index` (`requested_by`),
  KEY `employee_change_requests_case_id_index` (`case_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_change_requests`
--

LOCK TABLES `employee_change_requests` WRITE;
/*!40000 ALTER TABLE `employee_change_requests` DISABLE KEYS */;
/*!40000 ALTER TABLE `employee_change_requests` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_compensations`
--

DROP TABLE IF EXISTS `employee_compensations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_compensations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `contract_version_id` bigint unsigned DEFAULT NULL,
  `effective_from` date NOT NULL,
  `effective_to` date DEFAULT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `approved_case_id` bigint unsigned DEFAULT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `source_id` bigint unsigned DEFAULT NULL,
  `content_hash` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `supersedes_id` bigint unsigned DEFAULT NULL,
  `currency` char(3) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CNY',
  `base_salary_cents` bigint unsigned NOT NULL,
  `salary_scheme_code` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `payroll_scheme_id` bigint unsigned DEFAULT NULL,
  `payroll_scheme_version` int unsigned DEFAULT NULL,
  `parameter_overrides_json` json DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employee_compensations_employment_effective_unique` (`employment_id`,`effective_from`),
  KEY `employee_compensations_employment_id_index` (`employment_id`),
  KEY `employee_compensations_contract_version_idx` (`contract_version_id`),
  KEY `employee_compensations_scheme_idx` (`payroll_scheme_id`,`payroll_scheme_version`),
  KEY `employee_compensations_hash_idx` (`content_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_compensations`
--

LOCK TABLES `employee_compensations` WRITE;
/*!40000 ALTER TABLE `employee_compensations` DISABLE KEYS */;
/*!40000 ALTER TABLE `employee_compensations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_contacts`
--

DROP TABLE IF EXISTS `employee_contacts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_contacts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `relationship` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `phone_ciphertext` varchar(1024) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `email` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `is_emergency` tinyint(1) NOT NULL DEFAULT '0',
  `is_primary` tinyint(1) NOT NULL DEFAULT '0',
  `recorded_at` datetime(6) NOT NULL,
  `superseded_at` datetime(6) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `retirement_effective_on` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `employee_contacts_employment_id_index` (`employment_id`),
  KEY `employee_contacts_superseded_at_index` (`superseded_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_contacts`
--

LOCK TABLES `employee_contacts` WRITE;
/*!40000 ALTER TABLE `employee_contacts` DISABLE KEYS */;
/*!40000 ALTER TABLE `employee_contacts` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_educations`
--

DROP TABLE IF EXISTS `employee_educations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_educations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `school` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `degree` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `major` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `start_date` date NOT NULL,
  `end_date` date DEFAULT NULL,
  `notes` text COLLATE utf8mb4_unicode_ci,
  `recorded_at` datetime(6) NOT NULL,
  `superseded_at` datetime(6) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `retirement_effective_on` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `employee_educations_employment_id_index` (`employment_id`),
  KEY `employee_educations_superseded_at_index` (`superseded_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_educations`
--

LOCK TABLES `employee_educations` WRITE;
/*!40000 ALTER TABLE `employee_educations` DISABLE KEYS */;
/*!40000 ALTER TABLE `employee_educations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_experiences`
--

DROP TABLE IF EXISTS `employee_experiences`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_experiences` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `company` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `start_date` date NOT NULL,
  `end_date` date DEFAULT NULL,
  `leave_reason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `notes` text COLLATE utf8mb4_unicode_ci,
  `recorded_at` datetime(6) NOT NULL,
  `superseded_at` datetime(6) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `retirement_effective_on` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `employee_experiences_employment_id_index` (`employment_id`),
  KEY `employee_experiences_superseded_at_index` (`superseded_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_experiences`
--

LOCK TABLES `employee_experiences` WRITE;
/*!40000 ALTER TABLE `employee_experiences` DISABLE KEYS */;
/*!40000 ALTER TABLE `employee_experiences` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employee_import_batches`
--

DROP TABLE IF EXISTS `employee_import_batches`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employee_import_batches` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `uploaded_by` bigint unsigned NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'VALIDATING',
  `original_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `total_rows` int unsigned NOT NULL DEFAULT '0',
  `valid_rows` int unsigned NOT NULL DEFAULT '0',
  `failed_rows` int unsigned NOT NULL DEFAULT '0',
  `errors_json` json DEFAULT NULL,
  `validated_at` datetime(6) DEFAULT NULL,
  `committed_at` datetime(6) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `employee_import_batches_uploaded_by_index` (`uploaded_by`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employee_import_batches`
--

LOCK TABLES `employee_import_batches` WRITE;
/*!40000 ALTER TABLE `employee_import_batches` DISABLE KEYS */;
/*!40000 ALTER TABLE `employee_import_batches` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employment_archive_periods`
--

DROP TABLE IF EXISTS `employment_archive_periods`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employment_archive_periods` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `archived_from` date NOT NULL,
  `archived_to` date DEFAULT NULL,
  `archived_by` bigint unsigned NOT NULL,
  `restored_by` bigint unsigned DEFAULT NULL,
  `archive_reason` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `restore_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `recorded_at` timestamp(6) NOT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employment_archive_period_unique_idx` (`employment_id`,`archived_from`),
  KEY `employment_archive_period_scope_idx` (`employment_id`,`archived_from`,`archived_to`),
  KEY `employment_archive_period_open_idx` (`archived_to`,`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employment_archive_periods`
--

LOCK TABLES `employment_archive_periods` WRITE;
/*!40000 ALTER TABLE `employment_archive_periods` DISABLE KEYS */;
/*!40000 ALTER TABLE `employment_archive_periods` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employment_contract_versions`
--

DROP TABLE IF EXISTS `employment_contract_versions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employment_contract_versions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `terms_version` int unsigned NOT NULL,
  `document_version` int unsigned NOT NULL,
  `file_object_id` bigint unsigned DEFAULT NULL,
  `effective_from` date NOT NULL,
  `effective_to` date NOT NULL DEFAULT '9999-12-31',
  `agreed_salary_minor` bigint DEFAULT NULL,
  `agreed_currency` char(3) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `terms_hash` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'RECORDED',
  `activated_at` datetime(6) DEFAULT NULL,
  `activated_by` bigint unsigned DEFAULT NULL,
  `expires_at` date DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CASE',
  `source_id` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `contract_id` bigint unsigned DEFAULT NULL,
  `change_type` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `snapshot_json` json DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `contract_terms_version_unique` (`employment_id`,`terms_version`),
  KEY `employment_contract_versions_employment_id_index` (`employment_id`),
  KEY `contract_terms_hash_idx` (`terms_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employment_contract_versions`
--

LOCK TABLES `employment_contract_versions` WRITE;
/*!40000 ALTER TABLE `employment_contract_versions` DISABLE KEYS */;
/*!40000 ALTER TABLE `employment_contract_versions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employment_contracts`
--

DROP TABLE IF EXISTS `employment_contracts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employment_contracts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `contract_no` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `contract_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `start_date` date NOT NULL,
  `end_date` date DEFAULT NULL,
  `signed_on` date DEFAULT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `version` int unsigned NOT NULL DEFAULT '1',
  `previous_contract_id` bigint unsigned DEFAULT NULL,
  `renewed_by_id` bigint unsigned DEFAULT NULL,
  `template_id` bigint unsigned DEFAULT NULL,
  `terms_summary` text COLLATE utf8mb4_unicode_ci,
  `work_location` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `probation_end_date` date DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'API',
  `source_id` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `terminated_on` date DEFAULT NULL,
  `deleted_at` timestamp NULL DEFAULT NULL,
  `deleted_by` bigint unsigned DEFAULT NULL,
  `delete_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employment_contracts_contract_no_unique` (`contract_no`),
  KEY `employment_contracts_employment_id_index` (`employment_id`),
  KEY `employment_contracts_previous_contract_id_index` (`previous_contract_id`),
  KEY `employment_contracts_renewed_by_id_index` (`renewed_by_id`),
  KEY `employment_contracts_deleted_idx` (`deleted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employment_contracts`
--

LOCK TABLES `employment_contracts` WRITE;
/*!40000 ALTER TABLE `employment_contracts` DISABLE KEYS */;
/*!40000 ALTER TABLE `employment_contracts` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employment_terms`
--

DROP TABLE IF EXISTS `employment_terms`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employment_terms` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `version` int unsigned NOT NULL,
  `effective_from` date NOT NULL,
  `effective_to` date NOT NULL DEFAULT '9999-12-31',
  `probation_end_date` date DEFAULT NULL,
  `work_location` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `work_schedule` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `salary_scheme_code` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `base_salary_minor` bigint unsigned DEFAULT NULL,
  `salary_currency` char(3) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CNY',
  `notice_period_days` smallint unsigned NOT NULL DEFAULT '0',
  `confidentiality` tinyint(1) NOT NULL DEFAULT '0',
  `non_compete` tinyint(1) NOT NULL DEFAULT '0',
  `signed_at` datetime(6) DEFAULT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MANUAL',
  `source_id` bigint unsigned DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  `updated_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employment_terms_version_unique` (`employment_id`,`version`),
  KEY `employment_terms_employment_id_index` (`employment_id`),
  CONSTRAINT `employment_terms_valid_range_check` CHECK ((`effective_from` < `effective_to`))
) ENGINE=InnoDB AUTO_INCREMENT=19 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employment_terms`
--

LOCK TABLES `employment_terms` WRITE;
/*!40000 ALTER TABLE `employment_terms` DISABLE KEYS */;
INSERT INTO `employment_terms` VALUES (1,1,1,'2026-01-01','9999-12-31',NULL,'上海','STANDARD','DEMO-SCHEME',1800000,'CNY',30,1,0,'2026-01-01 00:00:00.000000','DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(2,2,1,'2026-01-01','9999-12-31',NULL,'上海','STANDARD','DEMO-SCHEME',900000,'CNY',30,1,0,'2026-01-01 00:00:00.000000','DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(3,3,1,'2026-01-01','9999-12-31',NULL,'上海','STANDARD','DEMO-SCHEME',1100000,'CNY',30,1,0,'2026-01-01 00:00:00.000000','DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(4,4,1,'2026-01-01','9999-12-31',NULL,'上海','STANDARD','DEMO-SCHEME',1300000,'CNY',30,1,0,'2026-01-01 00:00:00.000000','DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(5,5,1,'2026-01-01','9999-12-31',NULL,'上海','STANDARD','DEMO-SCHEME',1500000,'CNY',30,1,0,'2026-01-01 00:00:00.000000','DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(6,6,1,'2026-01-01','9999-12-31',NULL,'上海','STANDARD','DEMO-SCHEME',1200000,'CNY',30,1,0,'2026-01-01 00:00:00.000000','DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(7,1001,1,'2020-01-01','9999-12-31',NULL,'上海','STANDARD','SAL-EXEC',1200000,'CNY',0,0,0,NULL,'MIGRATION',1,'2026-12-30 22:55:23.000000',NULL,NULL),(8,1002,1,'2020-02-01','9999-12-31',NULL,'上海','STANDARD','SAL-PROF',900000,'CNY',0,0,0,NULL,'MIGRATION',2,'2026-12-30 22:55:23.000000',NULL,NULL),(9,1003,1,'2020-03-01','9999-12-31',NULL,'上海','STANDARD','SAL-PROF',1100000,'CNY',0,0,0,NULL,'MIGRATION',3,'2026-12-30 22:55:23.000000',NULL,NULL),(10,1004,1,'2020-04-01','9999-12-31',NULL,'北京','STANDARD','SAL-EXEC',1500000,'CNY',0,0,0,NULL,'MIGRATION',4,'2026-12-30 22:55:23.000000',NULL,NULL),(11,1005,1,'2021-01-01','9999-12-31',NULL,'上海','STANDARD','SAL-PROF',1000000,'CNY',0,0,0,NULL,'MIGRATION',5,'2026-12-30 22:55:23.000000',NULL,NULL),(12,1006,1,'2021-06-01','9999-12-31',NULL,'深圳','STANDARD','SAL-STD',800000,'CNY',0,0,0,NULL,'MIGRATION',6,'2026-12-30 22:55:23.000000',NULL,NULL),(13,1007,1,'2022-01-01','9999-12-31',NULL,'上海','STANDARD','SAL-STD',950000,'CNY',0,0,0,NULL,'MIGRATION',7,'2026-12-30 22:55:23.000000',NULL,NULL),(14,1008,1,'2022-03-01','9999-12-31',NULL,'北京','STANDARD','SAL-STD',1050000,'CNY',0,0,0,NULL,'MIGRATION',8,'2026-12-30 22:55:23.000000',NULL,NULL),(15,1009,1,'2022-07-01','9999-12-31',NULL,'上海','STANDARD','SAL-STD',880000,'CNY',0,0,0,NULL,'MIGRATION',9,'2026-12-30 22:55:23.000000',NULL,NULL),(16,1010,1,'2023-01-01','9999-12-31',NULL,'深圳','STANDARD','SAL-STD',1300000,'CNY',0,0,0,NULL,'MIGRATION',10,'2026-12-30 22:55:23.000000',NULL,NULL),(17,1011,1,'2023-06-01','9999-12-31',NULL,'上海','STANDARD','SAL-STD',980000,'CNY',0,0,0,NULL,'MIGRATION',11,'2026-12-30 22:55:23.000000',NULL,NULL),(18,1012,1,'2025-09-01','9999-12-31','2026-03-01','上海','STANDARD','SAL-STD',760000,'CNY',0,0,0,NULL,'MIGRATION',12,'2026-12-30 22:55:23.000000',NULL,NULL);
/*!40000 ALTER TABLE `employment_terms` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employment_user_links`
--

DROP TABLE IF EXISTS `employment_user_links`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employment_user_links` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `valid_from` date NOT NULL,
  `valid_to` date NOT NULL DEFAULT '9999-12-31',
  `recorded_at` datetime(6) NOT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MANUAL',
  `link_purpose` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'IDENTITY',
  `source_id` bigint unsigned DEFAULT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  `updated_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employment_user_links_purpose_unique` (`user_id`,`employment_id`,`valid_from`,`link_purpose`),
  KEY `employment_user_links_employment_id_index` (`employment_id`),
  CONSTRAINT `employment_user_links_valid_range_check` CHECK ((`valid_from` < `valid_to`))
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employment_user_links`
--

LOCK TABLES `employment_user_links` WRITE;
/*!40000 ALTER TABLE `employment_user_links` DISABLE KEYS */;
INSERT INTO `employment_user_links` VALUES (1,3,1,'2026-01-01','9999-12-31','2026-12-30 22:55:15.000000','DEMO_SEED','IDENTITY',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(2,4,2,'2026-01-01','9999-12-31','2026-12-30 22:55:15.000000','DEMO_SEED','IDENTITY',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(3,2,4,'2026-01-01','9999-12-31','2026-12-30 22:55:15.000000','DEMO_SEED','IDENTITY',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(4,1,5,'2026-01-01','9999-12-31','2026-12-30 22:55:15.000000','DEMO_SEED','IDENTITY',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(5,3,1001,'2026-01-01','9999-12-31','2026-12-30 22:55:25.000000','DEMO_APPROVER_SEED','WORKFLOW_APPROVER',NULL,'2026-12-30 22:55:25.000000','2026-12-30 22:55:25.000000'),(6,3,1004,'2026-01-01','9999-12-31','2026-12-30 22:55:25.000000','DEMO_APPROVER_SEED','WORKFLOW_APPROVER',NULL,'2026-12-30 22:55:25.000000','2026-12-30 22:55:25.000000'),(7,3,1005,'2026-01-01','9999-12-31','2026-12-30 22:55:25.000000','DEMO_APPROVER_SEED','WORKFLOW_APPROVER',NULL,'2026-12-30 22:55:25.000000','2026-12-30 22:55:25.000000');
/*!40000 ALTER TABLE `employment_user_links` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `employments`
--

DROP TABLE IF EXISTS `employments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `employments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `person_id` bigint unsigned NOT NULL,
  `employee_no` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employment_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PROBATION',
  `valid_from` date NOT NULL,
  `valid_to` date NOT NULL DEFAULT '9999-12-31',
  `hire_date` date NOT NULL,
  `termination_date` date DEFAULT NULL,
  `seniority_start_date` date NOT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `superseded_at` datetime(6) DEFAULT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MANUAL',
  `source_id` bigint unsigned DEFAULT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  `updated_at` datetime(6) DEFAULT NULL,
  `archived_at` timestamp NULL DEFAULT NULL,
  `archived_by` bigint unsigned DEFAULT NULL,
  `archive_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `employments_employee_no_unique` (`employee_no`),
  KEY `employments_person_id_index` (`person_id`),
  KEY `employments_superseded_at_index` (`superseded_at`),
  KEY `employments_archived_at_index` (`archived_at`),
  CONSTRAINT `employments_valid_range_check` CHECK ((`valid_from` < `valid_to`))
) ENGINE=InnoDB AUTO_INCREMENT=1013 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `employments`
--

LOCK TABLES `employments` WRITE;
/*!40000 ALTER TABLE `employments` DISABLE KEYS */;
INSERT INTO `employments` VALUES (1,1,'DEMO-0001','FULL_TIME','ACTIVE','2026-01-01','9999-12-31','2026-01-01',NULL,'2026-01-01','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000',NULL,NULL,NULL),(2,2,'DEMO-0002','FULL_TIME','ACTIVE','2026-01-01','9999-12-31','2026-01-01',NULL,'2026-01-01','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000',NULL,NULL,NULL),(3,3,'DEMO-0003','FULL_TIME','ACTIVE','2026-01-01','9999-12-31','2026-01-01',NULL,'2026-01-01','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000',NULL,NULL,NULL),(4,5,'DEMO-0005','FULL_TIME','ACTIVE','2026-01-01','9999-12-31','2026-01-01',NULL,'2026-01-01','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000',NULL,NULL,NULL),(5,6,'DEMO-0006','FULL_TIME','ACTIVE','2026-01-01','9999-12-31','2026-01-01',NULL,'2026-01-01','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000',NULL,NULL,NULL),(6,4,'DEMO-0004','FULL_TIME','ACTIVE','2026-01-01','9999-12-31','2026-01-01',NULL,'2026-01-01','2026-12-30 22:55:15.000000',NULL,'DEMO_SEED',NULL,'2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000',NULL,NULL,NULL),(1001,7,'E001','FULL_TIME','ACTIVE','2020-01-01','9999-12-31','2020-01-01',NULL,'2020-01-01','2026-12-30 22:55:22.000000',NULL,'MIGRATION',1,NULL,NULL,NULL,NULL,NULL),(1002,8,'E002','FULL_TIME','ACTIVE','2020-02-01','9999-12-31','2020-02-01',NULL,'2020-02-01','2026-12-30 22:55:22.000000',NULL,'MIGRATION',2,NULL,NULL,NULL,NULL,NULL),(1003,9,'E003','FULL_TIME','ACTIVE','2020-03-01','9999-12-31','2020-03-01',NULL,'2020-03-01','2026-12-30 22:55:22.000000',NULL,'MIGRATION',3,NULL,NULL,NULL,NULL,NULL),(1004,10,'E004','FULL_TIME','ACTIVE','2020-04-01','9999-12-31','2020-04-01',NULL,'2020-04-01','2026-12-30 22:55:22.000000',NULL,'MIGRATION',4,NULL,NULL,NULL,NULL,NULL),(1005,11,'E005','FULL_TIME','ACTIVE','2021-01-01','9999-12-31','2021-01-01',NULL,'2021-01-01','2026-12-30 22:55:22.000000',NULL,'MIGRATION',5,NULL,NULL,NULL,NULL,NULL),(1006,12,'E006','FULL_TIME','ACTIVE','2021-06-01','9999-12-31','2021-06-01',NULL,'2021-06-01','2026-12-30 22:55:22.000000',NULL,'MIGRATION',6,NULL,NULL,NULL,NULL,NULL),(1007,13,'E007','FULL_TIME','ACTIVE','2022-01-01','9999-12-31','2022-01-01',NULL,'2022-01-01','2026-12-30 22:55:22.000000',NULL,'MIGRATION',7,NULL,NULL,NULL,NULL,NULL),(1008,14,'E008','FULL_TIME','ACTIVE','2022-03-01','9999-12-31','2022-03-01',NULL,'2022-03-01','2026-12-30 22:55:22.000000',NULL,'MIGRATION',8,NULL,NULL,NULL,NULL,NULL),(1009,15,'E009','FULL_TIME','ACTIVE','2022-07-01','9999-12-31','2022-07-01',NULL,'2022-07-01','2026-12-30 22:55:22.000000',NULL,'MIGRATION',9,NULL,NULL,NULL,NULL,NULL),(1010,16,'E010','FULL_TIME','ACTIVE','2023-01-01','9999-12-31','2023-01-01',NULL,'2023-01-01','2026-12-30 22:55:22.000000',NULL,'MIGRATION',10,NULL,NULL,NULL,NULL,NULL),(1011,17,'E011','FULL_TIME','ACTIVE','2023-06-01','9999-12-31','2023-06-01',NULL,'2023-06-01','2026-12-30 22:55:22.000000',NULL,'MIGRATION',11,NULL,NULL,NULL,NULL,NULL),(1012,18,'E012','FULL_TIME','PROBATION','2025-09-01','9999-12-31','2025-09-01',NULL,'2025-09-01','2026-12-30 22:55:22.000000',NULL,'MIGRATION',12,NULL,NULL,NULL,NULL,NULL);
/*!40000 ALTER TABLE `employments` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `export_jobs`
--

DROP TABLE IF EXISTS `export_jobs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `export_jobs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `report_code` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `purpose` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `fields_json` json NOT NULL,
  `field_whitelist_json` json DEFAULT NULL,
  `filters_json` json NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'QUEUED',
  `row_count` bigint unsigned NOT NULL DEFAULT '0',
  `source_hash` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `file_object_id` bigint unsigned DEFAULT NULL,
  `expires_at` timestamp NOT NULL,
  `download_count` int unsigned NOT NULL DEFAULT '0',
  `max_downloads` int unsigned NOT NULL DEFAULT '5',
  `requested_by` bigint unsigned NOT NULL,
  `download_token_hash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `download_token_expires_at` timestamp NOT NULL,
  `watermark` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `audit_trail_json` json DEFAULT NULL,
  `part_no` int unsigned NOT NULL DEFAULT '1',
  `total_parts` int unsigned NOT NULL DEFAULT '1',
  `parent_job_id` bigint unsigned DEFAULT NULL,
  `failure_reason` text COLLATE utf8mb4_unicode_ci,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `export_jobs`
--

LOCK TABLES `export_jobs` WRITE;
/*!40000 ALTER TABLE `export_jobs` DISABLE KEYS */;
/*!40000 ALTER TABLE `export_jobs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `failed_jobs`
--

DROP TABLE IF EXISTS `failed_jobs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `failed_jobs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `uuid` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `connection` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `queue` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `payload` longtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `exception` longtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `failed_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `failed_jobs_uuid_unique` (`uuid`),
  KEY `failed_jobs_connection_queue_failed_at_index` (`connection`,`queue`,`failed_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `failed_jobs`
--

LOCK TABLES `failed_jobs` WRITE;
/*!40000 ALTER TABLE `failed_jobs` DISABLE KEYS */;
/*!40000 ALTER TABLE `failed_jobs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `feature_flags`
--

DROP TABLE IF EXISTS `feature_flags`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `feature_flags` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `flag` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `enabled` tinyint(1) NOT NULL DEFAULT '0',
  `updated_by` bigint unsigned DEFAULT NULL,
  `reason` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `feature_flags_flag_unique` (`flag`)
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `feature_flags`
--

LOCK TABLES `feature_flags` WRITE;
/*!40000 ALTER TABLE `feature_flags` DISABLE KEYS */;
INSERT INTO `feature_flags` VALUES (1,'payroll_enabled',0,NULL,'demo seed default-off risky domain','2026-12-30 22:55:24','2026-12-30 22:55:24'),(2,'time_enabled',0,NULL,'demo seed default-off risky domain','2026-12-30 22:55:24','2026-12-30 22:55:24'),(3,'self_service_enabled',0,NULL,'demo seed default-off risky domain','2026-12-30 22:55:24','2026-12-30 22:55:24'),(4,'recruitment_enabled',0,NULL,'demo seed default-off risky domain','2026-12-30 22:55:24','2026-12-30 22:55:24'),(5,'export_enabled',0,NULL,'demo seed default-off risky domain','2026-12-30 22:55:24','2026-12-30 22:55:24');
/*!40000 ALTER TABLE `feature_flags` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `file_objects`
--

DROP TABLE IF EXISTS `file_objects`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `file_objects` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `storage_key` varchar(512) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sha256` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `original_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mime` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `size_bytes` bigint unsigned NOT NULL,
  `owner_user_id` bigint unsigned DEFAULT NULL,
  `purpose` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `retention_class` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `legal_hold` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `file_objects_storage_key_unique` (`storage_key`),
  KEY `file_objects_sha256_index` (`sha256`),
  KEY `file_objects_owner_user_id_index` (`owner_user_id`),
  KEY `file_objects_purpose_index` (`purpose`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `file_objects`
--

LOCK TABLES `file_objects` WRITE;
/*!40000 ALTER TABLE `file_objects` DISABLE KEYS */;
/*!40000 ALTER TABLE `file_objects` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `holidays`
--

DROP TABLE IF EXISTS `holidays`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `holidays` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `date` date NOT NULL,
  `name` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `holidays_date_unique` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `holidays`
--

LOCK TABLES `holidays` WRITE;
/*!40000 ALTER TABLE `holidays` DISABLE KEYS */;
/*!40000 ALTER TABLE `holidays` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `iam_catalog_publication_guard`
--

DROP TABLE IF EXISTS `iam_catalog_publication_guard`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `iam_catalog_publication_guard` (
  `id` tinyint unsigned NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `iam_catalog_publication_guard`
--

LOCK TABLES `iam_catalog_publication_guard` WRITE;
/*!40000 ALTER TABLE `iam_catalog_publication_guard` DISABLE KEYS */;
INSERT INTO `iam_catalog_publication_guard` VALUES (1);
/*!40000 ALTER TABLE `iam_catalog_publication_guard` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `iam_catalog_revisions`
--

DROP TABLE IF EXISTS `iam_catalog_revisions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `iam_catalog_revisions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `version` bigint unsigned NOT NULL,
  `registry_digest` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `actor_user_id` bigint unsigned DEFAULT NULL,
  `diff_json` json NOT NULL,
  `reason` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `published_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `iam_catalog_revisions_version_unique` (`version`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `iam_catalog_revisions`
--

LOCK TABLES `iam_catalog_revisions` WRITE;
/*!40000 ALTER TABLE `iam_catalog_revisions` DISABLE KEYS */;
INSERT INTO `iam_catalog_revisions` VALUES (1,1,'af5b3dcfc09cf73dfeaff3543e8cfec5a500c265778fdd5156d8d02c48ef5da1','PUBLISHED',NULL,'{\"menu\": {\"digest\": \"86bcb8eec3542e42ffd1cf1b92eaa410f45e1956c6bec4935a9a2efc307ffdde\", \"page_nodes\": [{\"detail_of\": null, \"node_type\": \"governance\", \"page_code\": \"account\", \"sort_order\": 101, \"menu_visible\": true, \"directory_page_code\": \"menu-group-848b1b96e1e8429b\"}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"attendance\", \"sort_order\": 55, \"menu_visible\": true, \"directory_page_code\": \"menu-group-f4ba5f5964570996\"}, {\"detail_of\": null, \"node_type\": \"governance\", \"page_code\": \"benefits\", \"sort_order\": 110, \"menu_visible\": true, \"directory_page_code\": \"menu-group-848b1b96e1e8429b\"}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"dashboard\", \"sort_order\": 1, \"menu_visible\": true, \"directory_page_code\": \"menu-group-0853bf3c01440ea8\"}, {\"detail_of\": \"hr-employees\", \"node_type\": \"detail\", \"page_code\": \"employee-detail\", \"sort_order\": null, \"menu_visible\": false, \"directory_page_code\": null}, {\"detail_of\": null, \"node_type\": \"base\", \"page_code\": \"forbidden\", \"sort_order\": null, \"menu_visible\": false, \"directory_page_code\": null}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"hr-contracts\", \"sort_order\": 48, \"menu_visible\": true, \"directory_page_code\": \"menu-group-a88316fab089cc26\"}, {\"detail_of\": \"hr-contracts\", \"node_type\": \"detail\", \"page_code\": \"hr-contracts-by-id\", \"sort_order\": null, \"menu_visible\": false, \"directory_page_code\": null}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"hr-departments\", \"sort_order\": 27, \"menu_visible\": true, \"directory_page_code\": \"menu-group-5635374f91ba9726\"}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"hr-employees\", \"sort_order\": 16, \"menu_visible\": true, \"directory_page_code\": \"menu-group-f60282c6d68918d5\"}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"hr-movements\", \"sort_order\": 39, \"menu_visible\": true, \"directory_page_code\": \"menu-group-f60282c6d68918d5\"}, {\"detail_of\": \"hr-movements\", \"node_type\": \"detail\", \"page_code\": \"hr-movements-by-id\", \"sort_order\": null, \"menu_visible\": false, \"directory_page_code\": null}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"hr-positions\", \"sort_order\": 33, \"menu_visible\": true, \"directory_page_code\": \"menu-group-71fbda0312128420\"}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"leave\", \"sort_order\": 65, \"menu_visible\": true, \"directory_page_code\": \"menu-group-0fd48c54661913df\"}, {\"detail_of\": null, \"node_type\": \"base\", \"page_code\": \"login\", \"sort_order\": null, \"menu_visible\": false, \"directory_page_code\": null}, {\"detail_of\": null, \"node_type\": \"base\", \"page_code\": \"not-found\", \"sort_order\": null, \"menu_visible\": false, \"directory_page_code\": null}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"notices\", \"sort_order\": 134, \"menu_visible\": true, \"directory_page_code\": \"menu-group-f6c1ea9591de8b37\"}, {\"detail_of\": null, \"node_type\": \"governance\", \"page_code\": \"notifications\", \"sort_order\": 113, \"menu_visible\": true, \"directory_page_code\": \"menu-group-848b1b96e1e8429b\"}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"overtime\", \"sort_order\": 73, \"menu_visible\": true, \"directory_page_code\": \"menu-group-cf89a18a21ce0b27\"}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"payroll\", \"sort_order\": 86, \"menu_visible\": true, \"directory_page_code\": \"menu-group-81a6855ccf0025ef\"}, {\"detail_of\": \"payroll\", \"node_type\": \"detail\", \"page_code\": \"payroll-run-detail\", \"sort_order\": null, \"menu_visible\": false, \"directory_page_code\": null}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"performance\", \"sort_order\": 98, \"menu_visible\": true, \"directory_page_code\": \"menu-group-c43daa1f17a2e7af\"}, {\"detail_of\": \"performance\", \"node_type\": \"detail\", \"page_code\": \"performance-cycle-detail\", \"sort_order\": null, \"menu_visible\": false, \"directory_page_code\": null}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"recruitment-candidates\", \"sort_order\": 115, \"menu_visible\": true, \"directory_page_code\": \"menu-group-ea62aaa5589f6e5d\"}, {\"detail_of\": \"recruitment-candidates\", \"node_type\": \"detail\", \"page_code\": \"recruitment-candidates-by-id\", \"sort_order\": null, \"menu_visible\": false, \"directory_page_code\": null}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"recruitment-requests\", \"sort_order\": 108, \"menu_visible\": true, \"directory_page_code\": \"menu-group-e8e3a9f93f1f3cd8\"}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"reports\", \"sort_order\": 7, \"menu_visible\": true, \"directory_page_code\": \"menu-group-81921395adbe0a05\"}, {\"detail_of\": null, \"node_type\": \"governance\", \"page_code\": \"system-audit\", \"sort_order\": 114, \"menu_visible\": true, \"directory_page_code\": \"menu-group-848b1b96e1e8429b\"}, {\"detail_of\": null, \"node_type\": \"governance\", \"page_code\": \"system-pages\", \"sort_order\": 104, \"menu_visible\": true, \"directory_page_code\": \"menu-group-848b1b96e1e8429b\"}, {\"detail_of\": null, \"node_type\": \"governance\", \"page_code\": \"system-permissions\", \"sort_order\": 105, \"menu_visible\": true, \"directory_page_code\": \"menu-group-848b1b96e1e8429b\"}, {\"detail_of\": null, \"node_type\": \"governance\", \"page_code\": \"system-roles\", \"sort_order\": 103, \"menu_visible\": true, \"directory_page_code\": \"menu-group-848b1b96e1e8429b\"}, {\"detail_of\": null, \"node_type\": \"governance\", \"page_code\": \"system-settings\", \"sort_order\": 112, \"menu_visible\": true, \"directory_page_code\": \"menu-group-848b1b96e1e8429b\"}, {\"detail_of\": null, \"node_type\": \"governance\", \"page_code\": \"system-users\", \"sort_order\": 102, \"menu_visible\": true, \"directory_page_code\": \"menu-group-848b1b96e1e8429b\"}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"training\", \"sort_order\": 125, \"menu_visible\": true, \"directory_page_code\": \"menu-group-a9a72d3eb2261a6a\"}, {\"detail_of\": null, \"node_type\": \"workspace\", \"page_code\": \"travel\", \"sort_order\": 79, \"menu_visible\": true, \"directory_page_code\": \"menu-group-0bda9371ce1a6ec6\"}, {\"detail_of\": null, \"node_type\": \"governance\", \"page_code\": \"workflow\", \"sort_order\": 108, \"menu_visible\": true, \"directory_page_code\": \"menu-group-848b1b96e1e8429b\"}, {\"detail_of\": \"workflow\", \"node_type\": \"detail\", \"page_code\": \"workflow-case-detail\", \"sort_order\": null, \"menu_visible\": false, \"directory_page_code\": null}, {\"detail_of\": null, \"node_type\": \"base\", \"page_code\": \"workspace\", \"sort_order\": null, \"menu_visible\": false, \"directory_page_code\": null}], \"directories\": [{\"icon\": \"DataAnalysis\", \"label\": \"仪表盘\", \"order\": 1, \"page_code\": \"menu-group-0853bf3c01440ea8\"}, {\"icon\": \"Document\", \"label\": \"报表中心\", \"order\": 7, \"page_code\": \"menu-group-81921395adbe0a05\"}, {\"icon\": \"User\", \"label\": \"员工档案\", \"order\": 16, \"page_code\": \"menu-group-f60282c6d68918d5\"}, {\"icon\": \"Share\", \"label\": \"部门管理\", \"order\": 27, \"page_code\": \"menu-group-5635374f91ba9726\"}, {\"icon\": \"Briefcase\", \"label\": \"岗位管理\", \"order\": 33, \"page_code\": \"menu-group-71fbda0312128420\"}, {\"icon\": \"Files\", \"label\": \"劳动合同\", \"order\": 48, \"page_code\": \"menu-group-a88316fab089cc26\"}, {\"icon\": \"Clock\", \"label\": \"考勤打卡\", \"order\": 55, \"page_code\": \"menu-group-f4ba5f5964570996\"}, {\"icon\": \"Calendar\", \"label\": \"请假管理\", \"order\": 65, \"page_code\": \"menu-group-0fd48c54661913df\"}, {\"icon\": \"Timer\", \"label\": \"加班管理\", \"order\": 73, \"page_code\": \"menu-group-cf89a18a21ce0b27\"}, {\"icon\": \"Van\", \"label\": \"出差管理\", \"order\": 79, \"page_code\": \"menu-group-0bda9371ce1a6ec6\"}, {\"icon\": \"Money\", \"label\": \"薪资管理\", \"order\": 86, \"page_code\": \"menu-group-81a6855ccf0025ef\"}, {\"icon\": \"TrendCharts\", \"label\": \"绩效考核\", \"order\": 98, \"page_code\": \"menu-group-c43daa1f17a2e7af\"}, {\"icon\": \"Lock\", \"label\": \"系统管理\", \"order\": 101, \"page_code\": \"menu-group-848b1b96e1e8429b\"}, {\"icon\": \"Search\", \"label\": \"招聘需求\", \"order\": 108, \"page_code\": \"menu-group-e8e3a9f93f1f3cd8\"}, {\"icon\": \"UserFilled\", \"label\": \"候选人\", \"order\": 115, \"page_code\": \"menu-group-ea62aaa5589f6e5d\"}, {\"icon\": \"Reading\", \"label\": \"培训管理\", \"order\": 125, \"page_code\": \"menu-group-a9a72d3eb2261a6a\"}, {\"icon\": \"Bell\", \"label\": \"公告通知\", \"order\": 134, \"page_code\": \"menu-group-f6c1ea9591de8b37\"}], \"directory_count\": 17, \"menu_page_count\": 27, \"published_nodes\": 55, \"hidden_page_count\": 11}, \"pages\": {\"added\": [\"account\", \"attendance\", \"benefits\", \"dashboard\", \"employee-detail\", \"forbidden\", \"hr-contracts\", \"hr-contracts-by-id\", \"hr-departments\", \"hr-employees\", \"hr-movements\", \"hr-movements-by-id\", \"hr-positions\", \"leave\", \"login\", \"not-found\", \"notices\", \"notifications\", \"overtime\", \"payroll\", \"payroll-run-detail\", \"performance\", \"performance-cycle-detail\", \"recruitment-candidates\", \"recruitment-candidates-by-id\", \"recruitment-requests\", \"reports\", \"system-audit\", \"system-pages\", \"system-permissions\", \"system-roles\", \"system-settings\", \"system-users\", \"training\", \"travel\", \"workflow\", \"workflow-case-detail\", \"workspace\"], \"changed\": [], \"retired\": []}, \"actions\": {\"added\": [\"account|account.mfa.confirm\", \"account|account.mfa.disable\", \"account|account.mfa.enroll\", \"account|account.password.change\", \"account|account.sessions.revoke\", \"account|account.sessions.revoke.all\", \"attendance|attendance.close\", \"attendance|attendance.correction.request\", \"attendance|attendance.recalculate\", \"attendance|attendance.recalculation.retry\", \"attendance|attendance.reopen\", \"attendance|attendance.rule.publish\", \"attendance|attendance.schedule.create\", \"attendance|attendance.shift.create\", \"attendance|attendance.shift.disable\", \"attendance|attendance.shift.version\", \"benefits|benefit.enrollment.create\", \"benefits|benefit.plan.create\", \"benefits|benefit.transaction.record\", \"benefits|benefit.transaction.reverse\", \"benefits|payrollv1_payroll_statutory_parameters_post\", \"employee-detail|createEmployeeCertificates\", \"employee-detail|createEmployeeChangeRequests\", \"employee-detail|createEmployeeContacts\", \"employee-detail|createEmployeeEducation\", \"employee-detail|createEmployeeExperiences\", \"employee-detail|deleteDocument\", \"employee-detail|employee.change.submit\", \"employee-detail|employee.detail.archive\", \"employee-detail|employee.detail.assign\", \"employee-detail|employee.detail.restore\", \"employee-detail|employee.profile.certificates.retire\", \"employee-detail|employee.profile.contacts.retire\", \"employee-detail|employee.profile.education.retire\", \"employee-detail|employee.profile.experiences.retire\", \"employee-detail|updateEmployeeCertificates\", \"employee-detail|updateEmployeeChangeRequests\", \"employee-detail|updateEmployeeContacts\", \"employee-detail|updateEmployeeEducation\", \"employee-detail|updateEmployeeExperiences\", \"employee-detail|uploadEmploymentDocumentFile\", \"hr-contracts|createContractTemplate\", \"hr-contracts|people.contracts.create\", \"hr-contracts|publishContractTemplate\", \"hr-contracts-by-id|people.contract.detail.activate\", \"hr-contracts-by-id|people.contract.detail.amend\", \"hr-contracts-by-id|people.contract.detail.terminate\", \"hr-departments|addDepartmentMember\", \"hr-departments|org.departments.create\", \"hr-departments|org.departments.move\", \"hr-departments|org.departments.remove.member\", \"hr-employees|hr.employees.contract.create\", \"hr-employees|hr.employees.create.employment\", \"hr-employees|people.employee.import.upload\", \"hr-employees|people.employee.onboard\", \"hr-movements|lifecycle.checklist.update\", \"hr-movements|lifecycle.offboarding.create\", \"hr-movements|lifecycle.onboarding.create\", \"hr-movements|lifecycle.probation.create\", \"hr-movements|lifecycle.salary-change.create\", \"hr-movements|lifecycle.secondment.create\", \"hr-movements|lifecycle.transfer.create\", \"hr-positions|org.positions.create\", \"hr-positions|org.positions.edit\", \"hr-positions|org.positions.grade.upsert\", \"hr-positions|org.positions.requirements.version\", \"leave|leave.policy.create\", \"leave|leave.policy.retire\", \"leave|leave.request.cancel\", \"leave|leave.request.on-behalf\", \"leave|leave.request.revoke\", \"leave|leave.request.self\", \"leave|leave.type.create\", \"leave|leave.type.update\", \"notices|engagement.notice-templates.create\", \"notices|engagement.notices.archive\", \"notices|engagement.notices.audience-preview\", \"notices|engagement.notices.create\", \"notices|engagement.notices.create-revision\", \"notices|engagement.notices.decide\", \"notices|engagement.notices.publish-approved\", \"notices|engagement.notices.remind\", \"notices|engagement.notices.restore\", \"notices|engagement.notices.restore-trash\", \"notices|engagement.notices.retract\", \"notices|engagement.notices.schedule\", \"notices|engagement.notices.schedule.cancel\", \"notices|engagement.notices.submit\", \"notices|engagement.notices.trash\", \"notices|engagement.notices.update\", \"notices|engagementNoticesAcknowledge\", \"notifications|engagementNotificationsRead\", \"notifications|notifications.delivery.dispatch\", \"notifications|notifications.delivery.retry\", \"notifications|notifications.template.create\", \"overtime|overtime.policy.create\", \"overtime|overtime.policy.retire\", \"overtime|overtime.request.approve\", \"overtime|overtime.request.confirm\", \"overtime|overtime.request.self\", \"overtime|overtime.settlement.create\", \"payroll|payroll.compensation.create\", \"payroll|payroll.item.create\", \"payroll|payroll.item.retire\", \"payroll|payroll.item.version\", \"payroll|payroll.rule-version.create\", \"payroll|payroll.rule-version.publish\", \"payroll|payroll.rule-version.retire\", \"payroll|payroll.run.create\", \"payroll|payroll.run.publish\", \"payroll|payroll.run.review\", \"payroll|payroll.scheme.create\", \"payroll-run-detail|payroll.run.detail.approve\", \"payroll-run-detail|payroll.run.detail.assign-member\", \"payroll-run-detail|payroll.run.detail.calculate\", \"payroll-run-detail|payroll.run.detail.cancel\", \"payroll-run-detail|payroll.run.detail.close\", \"payroll-run-detail|payroll.run.detail.correct\", \"payroll-run-detail|payroll.run.detail.lock-inputs\", \"payroll-run-detail|payroll.run.detail.mark-paid\", \"payroll-run-detail|payroll.run.detail.publish\", \"payroll-run-detail|payroll.run.detail.reopen\", \"payroll-run-detail|payroll.run.detail.review\", \"payroll-run-detail|payroll.run.detail.void-correction\", \"performance|performance.appeal.create\", \"performance|performance.bonus-mapping.approve\", \"performance|performance.bonus-mapping.create\", \"performance|performance.cycle.create\", \"performance|performance.cycle.publish\", \"performance-cycle-detail|calibratePerformanceReview\", \"performance-cycle-detail|performanceReviewsStore\", \"performance-cycle-detail|performanceReviewsSubmit\", \"recruitment-candidates|recruitment.applications.create\", \"recruitment-candidates|recruitment.candidates.convert\", \"recruitment-candidates|recruitment.candidates.import\", \"recruitment-candidates|recruitment.candidates.move.stage\", \"recruitment-candidates|recruitment.candidates.talent-pool\", \"recruitment-candidates|recruitment.offers.accept\", \"recruitment-candidates|recruitment.offers.create\", \"recruitment-candidates-by-id|recruitmentCandidateCommunicationsStore\", \"recruitment-candidates-by-id|recruitmentCandidateEvaluationsStore\", \"recruitment-candidates-by-id|recruitmentInterviewsStore\", \"recruitment-requests|publishRequisitionOpening\", \"recruitment-requests|recruitment.requisitions.close\", \"recruitment-requests|recruitment.requisitions.create\", \"recruitment-requests|recruitment.requisitions.update\", \"reports|reporting.subscription-execution.retry\", \"reports|reportingExportsStore\", \"reports|reportingRun\", \"system-audit|platform.imports.commit\", \"system-audit|platform.imports.retry\", \"system-audit|platform.imports.upload\", \"system-audit|platform.imports.validate\", \"system-audit|system.audit.export\", \"system-pages|system.pages.configure-permissions\", \"system-pages|system.pages.create\", \"system-pages|system.pages.delete\", \"system-pages|system.pages.disable\", \"system-pages|system.pages.publish\", \"system-pages|system.pages.sync\", \"system-pages|system.pages.ui-permissions.manage\", \"system-pages|system.pages.update\", \"system-permissions|deleteAdminPermissionDraft\", \"system-permissions|system.permissions.activate\", \"system-permissions|system.permissions.bind-page\", \"system-permissions|system.permissions.create\", \"system-permissions|system.permissions.retire\", \"system-permissions|system.permissions.update\", \"system-roles|system.roles.activate\", \"system-roles|system.roles.copy\", \"system-roles|system.roles.create\", \"system-roles|system.roles.delete\", \"system-roles|system.roles.disable\", \"system-roles|system.roles.members\", \"system-roles|system.roles.rename\", \"system-roles|system.roles.save-authorization\", \"system-settings|system.settings.calendar.publish\", \"system-settings|system.settings.company-profile.save\", \"system-settings|system.settings.dictionary.update\", \"system-settings|system.settings.feature.update\", \"system-settings|system.settings.parameter.update\", \"system-users|system.users.assign.roles\", \"system-users|system.users.create\", \"system-users|system.users.disable\", \"system-users|system.users.edit\", \"system-users|system.users.enable\", \"system-users|system.users.reset-password\", \"system-users|system.users.revoke-sessions\", \"training|training.courses.update\", \"training|training.enrollments.cancel\", \"training|training.exam.attempt\", \"training|training.program.create\", \"training|training.programs.update\", \"training|training.sessions.update\", \"training|trainingCoursesStore\", \"training|trainingEnrollmentsComplete\", \"training|trainingEnrollmentsStore\", \"training|trainingExamsPublish\", \"training|trainingExamsStore\", \"training|trainingFeedbackStore\", \"training|trainingPlansStore\", \"training|trainingSessionCheckinsStore\", \"training|trainingSessionsStore\", \"travel|travel.expense.claim\", \"travel|travel.policy.publish\", \"travel|travel.request.approve\", \"travel|travel.request.cancel\", \"travel|travel.request.change\", \"travel|travel.request.create\", \"workflow|workflow.case.decide\", \"workflow|workflow.case.withdraw\", \"workflow|workflow.effect.retry\", \"workflow|workflow.template.version.create\"], \"changed\": [], \"retired\": []}, \"directories\": {\"added\": [\"menu-group-0853bf3c01440ea8\", \"menu-group-0bda9371ce1a6ec6\", \"menu-group-0fd48c54661913df\", \"menu-group-5635374f91ba9726\", \"menu-group-71fbda0312128420\", \"menu-group-81921395adbe0a05\", \"menu-group-81a6855ccf0025ef\", \"menu-group-848b1b96e1e8429b\", \"menu-group-a88316fab089cc26\", \"menu-group-a9a72d3eb2261a6a\", \"menu-group-c43daa1f17a2e7af\", \"menu-group-cf89a18a21ce0b27\", \"menu-group-e8e3a9f93f1f3cd8\", \"menu-group-ea62aaa5589f6e5d\", \"menu-group-f4ba5f5964570996\", \"menu-group-f60282c6d68918d5\", \"menu-group-f6c1ea9591de8b37\"], \"changed\": [], \"retired\": [], \"published\": 17, \"reparented_pages\": []}, \"node_counts\": {\"pages\": 38, \"directories\": 17, \"published_nodes\": 55}, \"capabilities\": {\"added\": [\"iam.user.read\", \"iam.user.manage\", \"iam.role.manage\", \"iam.binding.manage\", \"iam.session.manage\", \"iam.audit.read\", \"iam.menu.manage\", \"iam.permission.read\", \"iam.scope.manage\", \"iam.field.manage\", \"iam.page.read\", \"iam.page.create\", \"iam.page.update\", \"iam.page.delete\", \"iam.page.publish\", \"iam.page.disable\", \"iam.page.sync\", \"iam.page.bind-permission\", \"iam.permission.create\", \"iam.permission.update\", \"iam.permission.retire\", \"iam.permission.activate\", \"iam.role.read\", \"iam.role.create\", \"iam.role.update\", \"iam.role.delete\", \"iam.role.copy\", \"iam.role.authorize\", \"iam.role.assign-users\", \"iam.user.create\", \"iam.user.update\", \"iam.user.disable\", \"iam.user.reset-password\", \"iam.user.assign-roles\", \"iam.user.revoke-session\", \"iam.audit.export\", \"org.unit.read\", \"org.unit.manage\", \"org.tree.read\", \"org.unit.export\", \"org.position.read\", \"org.position.manage\", \"org.position.export\", \"benefit.read\", \"benefit.manage\", \"people.employee.read\", \"people.employee.manage\", \"people.assignment.manage\", \"people.contract.read\", \"people.contract.manage\", \"people.contract.delete\", \"people.contract.restore\", \"people.employee.archive\", \"people.employee.restore\", \"people.employee.export\", \"people.contract.export\", \"people.document.download\", \"workflow.case.read\", \"lifecycle.case.read\", \"lifecycle.onboarding.manage\", \"lifecycle.probation.manage\", \"lifecycle.transfer.manage\", \"lifecycle.terms.manage\", \"lifecycle.offboard.manage\", \"lifecycle.contract.manage\", \"lifecycle.rehire.manage\", \"lifecycle.checklist.manage\", \"workflow.case.create\", \"workflow.case.decide\", \"workflow.case.admin\", \"workflow.template.manage\", \"time.attendance.read\", \"time.punch.import\", \"time.attendance.correct.request\", \"time.calendar.read\", \"time.shift.manage\", \"time.punch.read\", \"time.attendance.export\", \"time.shift.read\", \"time.attendance.manage\", \"time.leave.read\", \"time.leave.request\", \"time.leave.type.manage\", \"time.leave.policy.read\", \"time.leave.policy.manage\", \"time.leave.request.on-behalf\", \"time.leave.admin\", \"time.leave.request.cancel\", \"time.leave.ledger.read\", \"time.calendar.manage\", \"time.overtime.read\", \"time.overtime.request\", \"time.overtime.manage\", \"time.overtime.settle\", \"time.travel.read\", \"time.travel.request\", \"time.travel.expense\", \"payroll.report.read\", \"payroll.run.read\", \"payroll.run.prepare\", \"payroll.configuration.manage\", \"payroll.configuration.publish\", \"payroll.run.review\", \"payroll.run.approve\", \"payroll.run.publish\", \"payroll.payslip.read\", \"payroll.payslip.read.self\", \"payroll.export\", \"payroll.run.close\", \"payroll.run.correct\", \"payroll.run.reopen\", \"payroll.parameters.read\", \"payroll.parameters.manage\", \"talent.recruitment.manage\", \"talent.performance.manage\", \"talent.training.manage\", \"recruitment.requisition.read\", \"recruitment.board.read\", \"recruitment.budget.read\", \"recruitment.requisition.manage\", \"recruitment.requisition.export\", \"recruitment.candidate.read\", \"recruitment.candidate.manage\", \"recruitment.interview.manage\", \"recruitment.offer.manage\", \"recruitment.offer.accept\", \"performance.cycle.read\", \"performance.cycle.manage\", \"performance.review.manage\", \"performance.review.submit\", \"performance.appeal.manage\", \"performance.calibration.manage\", \"performance.report.read\", \"training.program.read\", \"training.program.manage\", \"training.session.manage\", \"training.enrollment.manage\", \"training.completion.manage\", \"training.report.read\", \"engagement.notice.read\", \"engagement.notice.manage\", \"engagement.notice.publish\", \"engagement.notice.export\", \"notification.read\", \"engagement.notification.read\", \"reporting.dashboard.read\", \"reporting.export\", \"reporting.export.read\", \"reporting.report.read\", \"reporting.subscription.manage\", \"platform.settings.read\", \"system.settings.manage\", \"org.position.qualification.manage\", \"org.position.grade.manage\", \"org.position.staff.read\", \"lifecycle.secondment.manage\", \"people.document.read\", \"people.contract.template.manage\", \"people.contract.amend\", \"people.contract.terminate\", \"time.attendance.rule.read\", \"time.attendance.rule.manage\", \"time.shift.schedule.read\", \"time.shift.schedule.manage\", \"time.attendance.reopen\", \"time.attendance.device.read\", \"time.overtime.confirm\", \"time.timeoff.read\", \"time.travel.policy.read\", \"time.travel.policy.manage\", \"time.travel.approve\", \"time.travel.expense.manage\", \"payroll.compensation.read\", \"payroll.compensation.manage\", \"payroll.salary-adjustment.manage\", \"performance.indicator.manage\", \"performance.goal.manage\", \"performance.feedback.manage\", \"performance.result.publish\", \"recruitment.candidate.import\", \"recruitment.evaluation.manage\", \"recruitment.communication.manage\", \"recruitment.talent-pool.manage\", \"recruitment.candidate.convert\", \"training.plan.manage\", \"training.course.manage\", \"training.checkin.manage\", \"training.exam.manage\", \"training.feedback.manage\", \"training.record.read\", \"system.dictionary.manage\", \"system.parameter.manage\", \"system.backup.manage\", \"notification.template.manage\", \"notification.delivery.manage\", \"reporting.definition.manage\", \"platform.feature.manage\", \"platform.import.job.manage\", \"people.employee.import\", \"org.unit.import\", \"org.position.import\", \"people.contract.import\", \"time.attendance.import\", \"time.leave.import\", \"payroll.compensation.import\", \"benefit.import\"], \"changed\": [], \"retired\": []}, \"page_actions\": {\"added\": [\"account|account.mfa.confirm\", \"account|account.mfa.disable\", \"account|account.mfa.enroll\", \"account|account.password.change\", \"account|account.sessions.revoke\", \"account|account.sessions.revoke.all\", \"attendance|attendance.close\", \"attendance|attendance.correction.request\", \"attendance|attendance.recalculate\", \"attendance|attendance.recalculation.retry\", \"attendance|attendance.reopen\", \"attendance|attendance.rule.publish\", \"attendance|attendance.schedule.create\", \"attendance|attendance.shift.create\", \"attendance|attendance.shift.disable\", \"attendance|attendance.shift.version\", \"benefits|benefit.enrollment.create\", \"benefits|benefit.plan.create\", \"benefits|benefit.transaction.record\", \"benefits|benefit.transaction.reverse\", \"benefits|payrollv1_payroll_statutory_parameters_post\", \"employee-detail|createEmployeeCertificates\", \"employee-detail|createEmployeeChangeRequests\", \"employee-detail|createEmployeeContacts\", \"employee-detail|createEmployeeEducation\", \"employee-detail|createEmployeeExperiences\", \"employee-detail|deleteDocument\", \"employee-detail|employee.change.submit\", \"employee-detail|employee.detail.archive\", \"employee-detail|employee.detail.assign\", \"employee-detail|employee.detail.restore\", \"employee-detail|employee.profile.certificates.retire\", \"employee-detail|employee.profile.contacts.retire\", \"employee-detail|employee.profile.education.retire\", \"employee-detail|employee.profile.experiences.retire\", \"employee-detail|updateEmployeeCertificates\", \"employee-detail|updateEmployeeChangeRequests\", \"employee-detail|updateEmployeeContacts\", \"employee-detail|updateEmployeeEducation\", \"employee-detail|updateEmployeeExperiences\", \"employee-detail|uploadEmploymentDocumentFile\", \"hr-contracts|createContractTemplate\", \"hr-contracts|people.contracts.create\", \"hr-contracts|publishContractTemplate\", \"hr-contracts-by-id|people.contract.detail.activate\", \"hr-contracts-by-id|people.contract.detail.amend\", \"hr-contracts-by-id|people.contract.detail.terminate\", \"hr-departments|addDepartmentMember\", \"hr-departments|org.departments.create\", \"hr-departments|org.departments.move\", \"hr-departments|org.departments.remove.member\", \"hr-employees|hr.employees.contract.create\", \"hr-employees|hr.employees.create.employment\", \"hr-employees|people.employee.import.upload\", \"hr-employees|people.employee.onboard\", \"hr-movements|lifecycle.checklist.update\", \"hr-movements|lifecycle.offboarding.create\", \"hr-movements|lifecycle.onboarding.create\", \"hr-movements|lifecycle.probation.create\", \"hr-movements|lifecycle.salary-change.create\", \"hr-movements|lifecycle.secondment.create\", \"hr-movements|lifecycle.transfer.create\", \"hr-positions|org.positions.create\", \"hr-positions|org.positions.edit\", \"hr-positions|org.positions.grade.upsert\", \"hr-positions|org.positions.requirements.version\", \"leave|leave.policy.create\", \"leave|leave.policy.retire\", \"leave|leave.request.cancel\", \"leave|leave.request.on-behalf\", \"leave|leave.request.revoke\", \"leave|leave.request.self\", \"leave|leave.type.create\", \"leave|leave.type.update\", \"notices|engagement.notice-templates.create\", \"notices|engagement.notices.archive\", \"notices|engagement.notices.audience-preview\", \"notices|engagement.notices.create\", \"notices|engagement.notices.create-revision\", \"notices|engagement.notices.decide\", \"notices|engagement.notices.publish-approved\", \"notices|engagement.notices.remind\", \"notices|engagement.notices.restore\", \"notices|engagement.notices.restore-trash\", \"notices|engagement.notices.retract\", \"notices|engagement.notices.schedule\", \"notices|engagement.notices.schedule.cancel\", \"notices|engagement.notices.submit\", \"notices|engagement.notices.trash\", \"notices|engagement.notices.update\", \"notices|engagementNoticesAcknowledge\", \"notifications|engagementNotificationsRead\", \"notifications|notifications.delivery.dispatch\", \"notifications|notifications.delivery.retry\", \"notifications|notifications.template.create\", \"overtime|overtime.policy.create\", \"overtime|overtime.policy.retire\", \"overtime|overtime.request.approve\", \"overtime|overtime.request.confirm\", \"overtime|overtime.request.self\", \"overtime|overtime.settlement.create\", \"payroll|payroll.compensation.create\", \"payroll|payroll.item.create\", \"payroll|payroll.item.retire\", \"payroll|payroll.item.version\", \"payroll|payroll.rule-version.create\", \"payroll|payroll.rule-version.publish\", \"payroll|payroll.rule-version.retire\", \"payroll|payroll.run.create\", \"payroll|payroll.run.publish\", \"payroll|payroll.run.review\", \"payroll|payroll.scheme.create\", \"payroll-run-detail|payroll.run.detail.approve\", \"payroll-run-detail|payroll.run.detail.assign-member\", \"payroll-run-detail|payroll.run.detail.calculate\", \"payroll-run-detail|payroll.run.detail.cancel\", \"payroll-run-detail|payroll.run.detail.close\", \"payroll-run-detail|payroll.run.detail.correct\", \"payroll-run-detail|payroll.run.detail.lock-inputs\", \"payroll-run-detail|payroll.run.detail.mark-paid\", \"payroll-run-detail|payroll.run.detail.publish\", \"payroll-run-detail|payroll.run.detail.reopen\", \"payroll-run-detail|payroll.run.detail.review\", \"payroll-run-detail|payroll.run.detail.void-correction\", \"performance|performance.appeal.create\", \"performance|performance.bonus-mapping.approve\", \"performance|performance.bonus-mapping.create\", \"performance|performance.cycle.create\", \"performance|performance.cycle.publish\", \"performance-cycle-detail|calibratePerformanceReview\", \"performance-cycle-detail|performanceReviewsStore\", \"performance-cycle-detail|performanceReviewsSubmit\", \"recruitment-candidates|recruitment.applications.create\", \"recruitment-candidates|recruitment.candidates.convert\", \"recruitment-candidates|recruitment.candidates.import\", \"recruitment-candidates|recruitment.candidates.move.stage\", \"recruitment-candidates|recruitment.candidates.talent-pool\", \"recruitment-candidates|recruitment.offers.accept\", \"recruitment-candidates|recruitment.offers.create\", \"recruitment-candidates-by-id|recruitmentCandidateCommunicationsStore\", \"recruitment-candidates-by-id|recruitmentCandidateEvaluationsStore\", \"recruitment-candidates-by-id|recruitmentInterviewsStore\", \"recruitment-requests|publishRequisitionOpening\", \"recruitment-requests|recruitment.requisitions.close\", \"recruitment-requests|recruitment.requisitions.create\", \"recruitment-requests|recruitment.requisitions.update\", \"reports|reporting.subscription-execution.retry\", \"reports|reportingExportsStore\", \"reports|reportingRun\", \"system-audit|platform.imports.commit\", \"system-audit|platform.imports.retry\", \"system-audit|platform.imports.upload\", \"system-audit|platform.imports.validate\", \"system-audit|system.audit.export\", \"system-pages|system.pages.configure-permissions\", \"system-pages|system.pages.create\", \"system-pages|system.pages.delete\", \"system-pages|system.pages.disable\", \"system-pages|system.pages.publish\", \"system-pages|system.pages.sync\", \"system-pages|system.pages.ui-permissions.manage\", \"system-pages|system.pages.update\", \"system-permissions|deleteAdminPermissionDraft\", \"system-permissions|system.permissions.activate\", \"system-permissions|system.permissions.bind-page\", \"system-permissions|system.permissions.create\", \"system-permissions|system.permissions.retire\", \"system-permissions|system.permissions.update\", \"system-roles|system.roles.activate\", \"system-roles|system.roles.copy\", \"system-roles|system.roles.create\", \"system-roles|system.roles.delete\", \"system-roles|system.roles.disable\", \"system-roles|system.roles.members\", \"system-roles|system.roles.rename\", \"system-roles|system.roles.save-authorization\", \"system-settings|system.settings.calendar.publish\", \"system-settings|system.settings.company-profile.save\", \"system-settings|system.settings.dictionary.update\", \"system-settings|system.settings.feature.update\", \"system-settings|system.settings.parameter.update\", \"system-users|system.users.assign.roles\", \"system-users|system.users.create\", \"system-users|system.users.disable\", \"system-users|system.users.edit\", \"system-users|system.users.enable\", \"system-users|system.users.reset-password\", \"system-users|system.users.revoke-sessions\", \"training|training.courses.update\", \"training|training.enrollments.cancel\", \"training|training.exam.attempt\", \"training|training.program.create\", \"training|training.programs.update\", \"training|training.sessions.update\", \"training|trainingCoursesStore\", \"training|trainingEnrollmentsComplete\", \"training|trainingEnrollmentsStore\", \"training|trainingExamsPublish\", \"training|trainingExamsStore\", \"training|trainingFeedbackStore\", \"training|trainingPlansStore\", \"training|trainingSessionCheckinsStore\", \"training|trainingSessionsStore\", \"travel|travel.expense.claim\", \"travel|travel.policy.publish\", \"travel|travel.request.approve\", \"travel|travel.request.cancel\", \"travel|travel.request.change\", \"travel|travel.request.create\", \"workflow|workflow.case.decide\", \"workflow|workflow.case.withdraw\", \"workflow|workflow.effect.retry\", \"workflow|workflow.template.version.create\"], \"changed\": [], \"retired\": []}, \"ui_permissions\": {\"added\": [{\"operation_key\": \"create\", \"permission_key\": \"time.attendance\"}, {\"operation_key\": \"delete\", \"permission_key\": \"time.attendance\"}, {\"operation_key\": \"export\", \"permission_key\": \"time.attendance\"}, {\"operation_key\": \"import\", \"permission_key\": \"time.attendance\"}, {\"operation_key\": \"read\", \"permission_key\": \"time.attendance\"}, {\"operation_key\": \"update\", \"permission_key\": \"time.attendance\"}, {\"operation_key\": \"create\", \"permission_key\": \"benefits.plan\"}, {\"operation_key\": \"delete\", \"permission_key\": \"benefits.plan\"}, {\"operation_key\": \"read\", \"permission_key\": \"benefits.plan\"}, {\"operation_key\": \"update\", \"permission_key\": \"benefits.plan\"}, {\"operation_key\": \"create\", \"permission_key\": \"people.employee.detail\"}, {\"operation_key\": \"delete\", \"permission_key\": \"people.employee.detail\"}, {\"operation_key\": \"read\", \"permission_key\": \"people.employee.detail\"}, {\"operation_key\": \"update\", \"permission_key\": \"people.employee.detail\"}, {\"operation_key\": \"archive\", \"permission_key\": \"people.contract\"}, {\"operation_key\": \"create\", \"permission_key\": \"people.contract\"}, {\"operation_key\": \"create_template\", \"permission_key\": \"people.contract\"}, {\"operation_key\": \"publish_template\", \"permission_key\": \"people.contract\"}, {\"operation_key\": \"read\", \"permission_key\": \"people.contract\"}, {\"operation_key\": \"update\", \"permission_key\": \"people.contract\"}, {\"operation_key\": \"read\", \"permission_key\": \"people.contract.detail\"}, {\"operation_key\": \"update\", \"permission_key\": \"people.contract.detail\"}, {\"operation_key\": \"create\", \"permission_key\": \"people.department\"}, {\"operation_key\": \"delete\", \"permission_key\": \"people.department\"}, {\"operation_key\": \"export\", \"permission_key\": \"people.department\"}, {\"operation_key\": \"read\", \"permission_key\": \"people.department\"}, {\"operation_key\": \"update\", \"permission_key\": \"people.department\"}, {\"operation_key\": \"create\", \"permission_key\": \"people.employee\"}, {\"operation_key\": \"delete\", \"permission_key\": \"people.employee\"}, {\"operation_key\": \"export\", \"permission_key\": \"people.employee\"}, {\"operation_key\": \"import\", \"permission_key\": \"people.employee\"}, {\"operation_key\": \"read\", \"permission_key\": \"people.employee\"}, {\"operation_key\": \"restore\", \"permission_key\": \"people.employee\"}, {\"operation_key\": \"update\", \"permission_key\": \"people.employee\"}, {\"operation_key\": \"approve\", \"permission_key\": \"people.movement\"}, {\"operation_key\": \"create\", \"permission_key\": \"people.movement\"}, {\"operation_key\": \"read\", \"permission_key\": \"people.movement\"}, {\"operation_key\": \"update\", \"permission_key\": \"people.movement\"}, {\"operation_key\": \"create\", \"permission_key\": \"people.position\"}, {\"operation_key\": \"export\", \"permission_key\": \"people.position\"}, {\"operation_key\": \"import\", \"permission_key\": \"people.position\"}, {\"operation_key\": \"read\", \"permission_key\": \"people.position\"}, {\"operation_key\": \"update\", \"permission_key\": \"people.position\"}, {\"operation_key\": \"approve\", \"permission_key\": \"time.leave\"}, {\"operation_key\": \"create\", \"permission_key\": \"time.leave\"}, {\"operation_key\": \"delete\", \"permission_key\": \"time.leave\"}, {\"operation_key\": \"read\", \"permission_key\": \"time.leave\"}, {\"operation_key\": \"update\", \"permission_key\": \"time.leave\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.6f53b128fb8b24415060d6dcc734037ebc3cd656200f5f91af8f3e0b0567f82e\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.27ab0e0ec329ca6656d25f05af8e4b68f66d09a26384004b9596ffb8a64f9d17\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.b83898e717b6477be54ddc2b3932f552df232ad35ddc1260f7dba1e3327f3c76\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.e990e87f0e30c5603f0c37ff9f533f32fecb953cd400529ec2d191dc89d7aec6\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.f1c6df63fbf73dee62cd1a080c6af043c67e5b400663f0368cb95062b5f2f2f8\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.5516665e057fca7739383ef85ba1e83627bea679148aa28720fb78c03c3577e7\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.cf54dc91d23a8db6001227df456e2dd859d22cb1572d7b7cd5ba9f79eefbf5a1\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.37baa88b9347cdf08c84a52cd5543dac619b508e9af71f08c90ef2ab7dd0f75e\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.5dd392c79dcecfed821164a1078d2fb2cfa567318d77125cca0d0ae1381b6c70\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.99b8f9470be27f3ba1a9bf4cf665bb654f7d61e922ec7511ad9807d2b8ed42e3\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.a60e0a09df97dd0742802967d0f78dafc9ccd9872d0f78ded921ea9332258acf\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.a98c0e10a02757868c21960a2582e7d76aeef59dcef6a5ed086bd06ab528ae01\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.5515aa17d73c82ebdb19f512bf9f2210311bdb8d083a44edcaf37953ec2683fe\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.2ba47f2ab6e23d922cab5a6d138cfd4adbb1e74fa2cc662f60e00bd549849522\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.a5e16b84a78c2c8d18c1000c3b4055f2adf84b95ce15b9b01b71de365d655c94\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.4efea6061530bfc732e80c2a67879f834254326382e378c40fd090a57d1c4eac\"}, {\"operation_key\": \"read\", \"permission_key\": \"nav.directory.entry.ae3ccbdf2e23941b4d8df5e4a651e549dfcbd57fc8183e70954eb0d6dfd72adf\"}, {\"operation_key\": \"archive\", \"permission_key\": \"platform.notice\"}, {\"operation_key\": \"create\", \"permission_key\": \"platform.notice\"}, {\"operation_key\": \"delete\", \"permission_key\": \"platform.notice\"}, {\"operation_key\": \"publish\", \"permission_key\": \"platform.notice\"}, {\"operation_key\": \"read\", \"permission_key\": \"platform.notice\"}, {\"operation_key\": \"update\", \"permission_key\": \"platform.notice\"}, {\"operation_key\": \"create\", \"permission_key\": \"platform.notification.delivery\"}, {\"operation_key\": \"read\", \"permission_key\": \"platform.notification.delivery\"}, {\"operation_key\": \"update\", \"permission_key\": \"platform.notification.delivery\"}, {\"operation_key\": \"create\", \"permission_key\": \"platform.notification.template\"}, {\"operation_key\": \"read\", \"permission_key\": \"platform.notification.template\"}, {\"operation_key\": \"approve\", \"permission_key\": \"time.overtime\"}, {\"operation_key\": \"create\", \"permission_key\": \"time.overtime\"}, {\"operation_key\": \"read\", \"permission_key\": \"time.overtime\"}, {\"operation_key\": \"update\", \"permission_key\": \"time.overtime\"}, {\"operation_key\": \"approve\", \"permission_key\": \"payroll.run\"}, {\"operation_key\": \"create\", \"permission_key\": \"payroll.run\"}, {\"operation_key\": \"publish\", \"permission_key\": \"payroll.run\"}, {\"operation_key\": \"read\", \"permission_key\": \"payroll.run\"}, {\"operation_key\": \"update\", \"permission_key\": \"payroll.run\"}, {\"operation_key\": \"publish\", \"permission_key\": \"payroll.run.detail\"}, {\"operation_key\": \"read\", \"permission_key\": \"payroll.run.detail\"}, {\"operation_key\": \"update\", \"permission_key\": \"payroll.run.detail\"}, {\"operation_key\": \"approve\", \"permission_key\": \"talent.performance\"}, {\"operation_key\": \"create\", \"permission_key\": \"talent.performance\"}, {\"operation_key\": \"publish\", \"permission_key\": \"talent.performance\"}, {\"operation_key\": \"read\", \"permission_key\": \"talent.performance\"}, {\"operation_key\": \"update\", \"permission_key\": \"talent.performance\"}, {\"operation_key\": \"approve\", \"permission_key\": \"talent.recruitment\"}, {\"operation_key\": \"create\", \"permission_key\": \"talent.recruitment\"}, {\"operation_key\": \"read\", \"permission_key\": \"talent.recruitment\"}, {\"operation_key\": \"update\", \"permission_key\": \"talent.recruitment\"}, {\"operation_key\": \"export\", \"permission_key\": \"reporting.report\"}, {\"operation_key\": \"read\", \"permission_key\": \"reporting.report\"}, {\"operation_key\": \"export\", \"permission_key\": \"platform.audit\"}, {\"operation_key\": \"read\", \"permission_key\": \"platform.audit\"}, {\"operation_key\": \"create\", \"permission_key\": \"platform.system-pages\"}, {\"operation_key\": \"deactivate\", \"permission_key\": \"platform.system-pages\"}, {\"operation_key\": \"publish\", \"permission_key\": \"platform.system-pages\"}, {\"operation_key\": \"read\", \"permission_key\": \"platform.system-pages\"}, {\"operation_key\": \"update\", \"permission_key\": \"platform.system-pages\"}, {\"operation_key\": \"create\", \"permission_key\": \"platform.page-ui-permissions\"}, {\"operation_key\": \"delete\", \"permission_key\": \"platform.page-ui-permissions\"}, {\"operation_key\": \"read\", \"permission_key\": \"platform.page-ui-permissions\"}, {\"operation_key\": \"update\", \"permission_key\": \"platform.page-ui-permissions\"}, {\"operation_key\": \"activate\", \"permission_key\": \"platform.system-permissions\"}, {\"operation_key\": \"create\", \"permission_key\": \"platform.system-permissions\"}, {\"operation_key\": \"deactivate\", \"permission_key\": \"platform.system-permissions\"}, {\"operation_key\": \"delete\", \"permission_key\": \"platform.system-permissions\"}, {\"operation_key\": \"read\", \"permission_key\": \"platform.system-permissions\"}, {\"operation_key\": \"update\", \"permission_key\": \"platform.system-permissions\"}, {\"operation_key\": \"activate\", \"permission_key\": \"platform.system-roles\"}, {\"operation_key\": \"assign\", \"permission_key\": \"platform.system-roles\"}, {\"operation_key\": \"create\", \"permission_key\": \"platform.system-roles\"}, {\"operation_key\": \"deactivate\", \"permission_key\": \"platform.system-roles\"}, {\"operation_key\": \"delete\", \"permission_key\": \"platform.system-roles\"}, {\"operation_key\": \"read\", \"permission_key\": \"platform.system-roles\"}, {\"operation_key\": \"update\", \"permission_key\": \"platform.system-roles\"}, {\"operation_key\": \"activate\", \"permission_key\": \"platform.system-users\"}, {\"operation_key\": \"assign\", \"permission_key\": \"platform.system-users\"}, {\"operation_key\": \"create\", \"permission_key\": \"platform.system-users\"}, {\"operation_key\": \"deactivate\", \"permission_key\": \"platform.system-users\"}, {\"operation_key\": \"read\", \"permission_key\": \"platform.system-users\"}, {\"operation_key\": \"reset_password\", \"permission_key\": \"platform.system-users\"}, {\"operation_key\": \"revoke_sessions\", \"permission_key\": \"platform.system-users\"}, {\"operation_key\": \"update\", \"permission_key\": \"platform.system-users\"}, {\"operation_key\": \"create\", \"permission_key\": \"talent.training\"}, {\"operation_key\": \"delete\", \"permission_key\": \"talent.training\"}, {\"operation_key\": \"publish\", \"permission_key\": \"talent.training\"}, {\"operation_key\": \"read\", \"permission_key\": \"talent.training\"}, {\"operation_key\": \"update\", \"permission_key\": \"talent.training\"}, {\"operation_key\": \"approve\", \"permission_key\": \"time.travel\"}, {\"operation_key\": \"create\", \"permission_key\": \"time.travel\"}, {\"operation_key\": \"publish\", \"permission_key\": \"time.travel\"}, {\"operation_key\": \"read\", \"permission_key\": \"time.travel\"}, {\"operation_key\": \"update\", \"permission_key\": \"time.travel\"}, {\"operation_key\": \"approve\", \"permission_key\": \"platform.workflow\"}, {\"operation_key\": \"create\", \"permission_key\": \"platform.workflow\"}, {\"operation_key\": \"read\", \"permission_key\": \"platform.workflow\"}, {\"operation_key\": \"review\", \"permission_key\": \"platform.workflow\"}, {\"operation_key\": \"update\", \"permission_key\": \"platform.workflow\"}], \"changed\": [], \"retired\": [], \"blockers\": [], \"restored\": [], \"impact_hash\": \"4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945\", \"revoked_rows\": 0, \"affected_role_count\": 0}, \"security_reduction\": {\"role_codes\": [], \"role_grants\": 0, \"affected_users\": 0, \"replayed_users\": 0, \"affected_user_ids\": [], \"replayed_user_ids\": [], \"authority_bindings\": 0}}','hrms:install baseline','2026-12-30 22:54:48','2026-12-30 22:54:49','2026-12-30 22:54:49');
/*!40000 ALTER TABLE `iam_catalog_revisions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `iam_data_scope_policies`
--

DROP TABLE IF EXISTS `iam_data_scope_policies`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `iam_data_scope_policies` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `template_code` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,
  `label` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `anchor_type` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `sort_order` int unsigned NOT NULL DEFAULT '0',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `iam_data_scope_policies_template_code_unique` (`template_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `iam_data_scope_policies`
--

LOCK TABLES `iam_data_scope_policies` WRITE;
/*!40000 ALTER TABLE `iam_data_scope_policies` DISABLE KEYS */;
/*!40000 ALTER TABLE `iam_data_scope_policies` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `iam_field_policies`
--

DROP TABLE IF EXISTS `iam_field_policies`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `iam_field_policies` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `field_key` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `field_profile` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `iam_field_policies_field_key_unique` (`field_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `iam_field_policies`
--

LOCK TABLES `iam_field_policies` WRITE;
/*!40000 ALTER TABLE `iam_field_policies` DISABLE KEYS */;
/*!40000 ALTER TABLE `iam_field_policies` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `iam_page_actions`
--

DROP TABLE IF EXISTS `iam_page_actions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `iam_page_actions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `page_code` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `action_key` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `capability_code` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `label_zh` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sort_order` int NOT NULL DEFAULT '0',
  `state` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `registry_ref` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `iam_page_action_unique` (`page_code`,`action_key`),
  KEY `iam_page_actions_capability_foreign` (`capability_code`),
  CONSTRAINT `iam_page_actions_capability_foreign` FOREIGN KEY (`capability_code`) REFERENCES `capabilities` (`code`),
  CONSTRAINT `iam_page_actions_page_foreign` FOREIGN KEY (`page_code`) REFERENCES `iam_pages` (`page_code`)
) ENGINE=InnoDB AUTO_INCREMENT=214 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `iam_page_actions`
--

LOCK TABLES `iam_page_actions` WRITE;
/*!40000 ALTER TABLE `iam_page_actions` DISABLE KEYS */;
INSERT INTO `iam_page_actions` VALUES (1,'account','account.mfa.confirm','iam.session.manage','确认动态口令',1,'ACTIVE','account@account.mfa.confirm',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(2,'account','account.mfa.disable','iam.session.manage','停用双因素认证',2,'ACTIVE','account@account.mfa.disable',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(3,'account','account.mfa.enroll','iam.session.manage','绑定动态口令',3,'ACTIVE','account@account.mfa.enroll',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(4,'account','account.password.change','iam.session.manage','修改登录密码',4,'ACTIVE','account@account.password.change',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(5,'account','account.sessions.revoke','iam.session.manage','撤销会话',5,'ACTIVE','account@account.sessions.revoke',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(6,'account','account.sessions.revoke.all','iam.session.manage','退出全部会话',6,'ACTIVE','account@account.sessions.revoke.all',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(7,'attendance','attendance.close','time.attendance.manage','考勤关账',1,'ACTIVE','attendance@attendance.close',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(8,'attendance','attendance.correction.request','time.attendance.correct.request','发起补卡',2,'ACTIVE','attendance@attendance.correction.request',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(9,'attendance','attendance.recalculate','time.attendance.manage','重算考勤月',3,'ACTIVE','attendance@attendance.recalculate',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(10,'attendance','attendance.recalculation.retry','time.attendance.manage','重试考勤重算',4,'ACTIVE','attendance@attendance.recalculation.retry',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(11,'attendance','attendance.reopen','time.attendance.reopen','重开考勤月结',5,'ACTIVE','attendance@attendance.reopen',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(12,'attendance','attendance.rule.publish','time.attendance.rule.manage','发布考勤规则版本',6,'ACTIVE','attendance@attendance.rule.publish',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(13,'attendance','attendance.schedule.create','time.shift.schedule.manage','保存排班',7,'ACTIVE','attendance@attendance.schedule.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(14,'attendance','attendance.shift.create','time.shift.manage','创建班次',8,'ACTIVE','attendance@attendance.shift.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(15,'attendance','attendance.shift.disable','time.shift.manage','停用班次',9,'ACTIVE','attendance@attendance.shift.disable',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(16,'attendance','attendance.shift.version','time.shift.manage','发布班次新版本',10,'ACTIVE','attendance@attendance.shift.version',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(17,'benefits','benefit.enrollment.create','benefit.manage','新增参保登记',1,'ACTIVE','benefits@benefit.enrollment.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(18,'benefits','benefit.plan.create','benefit.manage','创建福利方案版本',2,'ACTIVE','benefits@benefit.plan.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(19,'benefits','benefit.transaction.record','benefit.manage','登记福利发放',3,'ACTIVE','benefits@benefit.transaction.record',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(20,'benefits','benefit.transaction.reverse','benefit.manage','冲销福利缴款',4,'ACTIVE','benefits@benefit.transaction.reverse',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(21,'benefits','payrollv1_payroll_statutory_parameters_post','payroll.parameters.manage','新增法定参数版本',5,'ACTIVE','benefits@payrollv1_payroll_statutory_parameters_post',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(22,'employee-detail','createEmployeeCertificates','people.employee.manage','新增员工证书',1,'ACTIVE','employee-detail@createEmployeeCertificates',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(23,'employee-detail','createEmployeeChangeRequests','people.employee.manage','新增资料变更申请',2,'ACTIVE','employee-detail@createEmployeeChangeRequests',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(24,'employee-detail','createEmployeeContacts','people.employee.manage','新增员工联系人',3,'ACTIVE','employee-detail@createEmployeeContacts',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(25,'employee-detail','createEmployeeEducation','people.employee.manage','新增教育经历',4,'ACTIVE','employee-detail@createEmployeeEducation',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(26,'employee-detail','createEmployeeExperiences','people.employee.manage','新增工作经历',5,'ACTIVE','employee-detail@createEmployeeExperiences',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(27,'employee-detail','deleteDocument','people.employee.manage','删除员工附件',6,'ACTIVE','employee-detail@deleteDocument',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(28,'employee-detail','employee.change.submit','people.employee.manage','提交资料变更审批',7,'ACTIVE','employee-detail@employee.change.submit',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(29,'employee-detail','employee.detail.archive','people.employee.archive','归档员工',8,'ACTIVE','employee-detail@employee.detail.archive',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(30,'employee-detail','employee.detail.assign','people.assignment.manage','调整任职',9,'ACTIVE','employee-detail@employee.detail.assign',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(31,'employee-detail','employee.detail.restore','people.employee.restore','恢复员工',10,'ACTIVE','employee-detail@employee.detail.restore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(32,'employee-detail','employee.profile.certificates.retire','people.employee.manage','退役子档案记录',11,'ACTIVE','employee-detail@employee.profile.certificates.retire',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(33,'employee-detail','employee.profile.contacts.retire','people.employee.manage','退役子档案记录',12,'ACTIVE','employee-detail@employee.profile.contacts.retire',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(34,'employee-detail','employee.profile.education.retire','people.employee.manage','退役子档案记录',13,'ACTIVE','employee-detail@employee.profile.education.retire',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(35,'employee-detail','employee.profile.experiences.retire','people.employee.manage','退役子档案记录',14,'ACTIVE','employee-detail@employee.profile.experiences.retire',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(36,'employee-detail','updateEmployeeCertificates','people.employee.manage','更新员工证书',15,'ACTIVE','employee-detail@updateEmployeeCertificates',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(37,'employee-detail','updateEmployeeChangeRequests','people.employee.manage','更新资料变更申请',16,'ACTIVE','employee-detail@updateEmployeeChangeRequests',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(38,'employee-detail','updateEmployeeContacts','people.employee.manage','更新员工联系人',17,'ACTIVE','employee-detail@updateEmployeeContacts',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(39,'employee-detail','updateEmployeeEducation','people.employee.manage','更新教育经历',18,'ACTIVE','employee-detail@updateEmployeeEducation',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(40,'employee-detail','updateEmployeeExperiences','people.employee.manage','更新工作经历',19,'ACTIVE','employee-detail@updateEmployeeExperiences',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(41,'employee-detail','uploadEmploymentDocumentFile','people.document.read','上传员工附件',20,'ACTIVE','employee-detail@uploadEmploymentDocumentFile',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(42,'hr-contracts','createContractTemplate','people.contract.template.manage','新增合同模板',1,'ACTIVE','hr-contracts@createContractTemplate',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(43,'hr-contracts','people.contracts.create','people.contract.manage','签订劳动合同',2,'ACTIVE','hr-contracts@people.contracts.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(44,'hr-contracts','publishContractTemplate','people.contract.template.manage','发布合同模板',3,'ACTIVE','hr-contracts@publishContractTemplate',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(45,'hr-contracts-by-id','people.contract.detail.activate','people.contract.manage','激活劳动合同',1,'ACTIVE','hr-contracts-by-id@people.contract.detail.activate',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(46,'hr-contracts-by-id','people.contract.detail.amend','people.contract.amend','新增合同变更',2,'ACTIVE','hr-contracts-by-id@people.contract.detail.amend',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(47,'hr-contracts-by-id','people.contract.detail.terminate','people.contract.terminate','终止劳动合同',3,'ACTIVE','hr-contracts-by-id@people.contract.detail.terminate',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(48,'hr-departments','addDepartmentMember','org.unit.manage','添加部门成员',1,'ACTIVE','hr-departments@addDepartmentMember',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(49,'hr-departments','org.departments.create','org.unit.manage','新建部门',2,'ACTIVE','hr-departments@org.departments.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(50,'hr-departments','org.departments.move','org.unit.manage','调整部门层级',3,'ACTIVE','hr-departments@org.departments.move',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(51,'hr-departments','org.departments.remove.member','org.unit.manage','移除部门成员',4,'ACTIVE','hr-departments@org.departments.remove.member',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(52,'hr-employees','hr.employees.contract.create','people.contract.manage','签订劳动合同',1,'ACTIVE','hr-employees@hr.employees.contract.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(53,'hr-employees','hr.employees.create.employment','people.employee.manage','新建任职',2,'ACTIVE','hr-employees@hr.employees.create.employment',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(54,'hr-employees','people.employee.import.upload','platform.import.job.manage','导入员工主数据',3,'ACTIVE','hr-employees@people.employee.import.upload',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(55,'hr-employees','people.employee.onboard','people.employee.manage','发起员工入职',4,'ACTIVE','hr-employees@people.employee.onboard',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(56,'hr-movements','lifecycle.checklist.update','lifecycle.checklist.manage','更新入职任务',1,'ACTIVE','hr-movements@lifecycle.checklist.update',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(57,'hr-movements','lifecycle.offboarding.create','lifecycle.offboard.manage','发起离职',2,'ACTIVE','hr-movements@lifecycle.offboarding.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(58,'hr-movements','lifecycle.onboarding.create','lifecycle.onboarding.manage','发起入职',3,'ACTIVE','hr-movements@lifecycle.onboarding.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(59,'hr-movements','lifecycle.probation.create','lifecycle.probation.manage','发起转正',4,'ACTIVE','hr-movements@lifecycle.probation.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(60,'hr-movements','lifecycle.salary-change.create','lifecycle.terms.manage','发起调薪',5,'ACTIVE','hr-movements@lifecycle.salary-change.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(61,'hr-movements','lifecycle.secondment.create','lifecycle.secondment.manage','发起借调',6,'ACTIVE','hr-movements@lifecycle.secondment.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(62,'hr-movements','lifecycle.transfer.create','lifecycle.transfer.manage','发起调岗',7,'ACTIVE','hr-movements@lifecycle.transfer.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(63,'hr-positions','org.positions.create','org.position.manage','新增岗位',1,'ACTIVE','hr-positions@org.positions.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(64,'hr-positions','org.positions.edit','org.position.manage','编辑岗位',2,'ACTIVE','hr-positions@org.positions.edit',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(65,'hr-positions','org.positions.grade.upsert','org.position.grade.manage','维护岗位职级',3,'ACTIVE','hr-positions@org.positions.grade.upsert',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(66,'hr-positions','org.positions.requirements.version','org.position.qualification.manage','追加任职资格版本',4,'ACTIVE','hr-positions@org.positions.requirements.version',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(67,'leave','leave.policy.create','time.leave.policy.manage','发布假期规则版本',1,'ACTIVE','leave@leave.policy.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(68,'leave','leave.policy.retire','time.leave.policy.manage','停用假期规则版本',2,'ACTIVE','leave@leave.policy.retire',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(69,'leave','leave.request.cancel','time.leave.request.cancel','撤回请假申请',3,'ACTIVE','leave@leave.request.cancel',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(70,'leave','leave.request.on-behalf','time.leave.request.on-behalf','代员工申请请假',4,'ACTIVE','leave@leave.request.on-behalf',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(71,'leave','leave.request.revoke','time.leave.admin','销假冲正',5,'ACTIVE','leave@leave.request.revoke',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(72,'leave','leave.request.self','time.leave.request','提交本人请假',6,'ACTIVE','leave@leave.request.self',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(73,'leave','leave.type.create','time.leave.type.manage','新增假期类型',7,'ACTIVE','leave@leave.type.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(74,'leave','leave.type.update','time.leave.type.manage','编辑假期类型',8,'ACTIVE','leave@leave.type.update',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(75,'notices','engagement.notice-templates.create','engagement.notice.manage','发布公告模板版本',1,'ACTIVE','notices@engagement.notice-templates.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(76,'notices','engagement.notices.archive','engagement.notice.manage','归档公告',2,'ACTIVE','notices@engagement.notices.archive',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(77,'notices','engagement.notices.audience-preview','engagement.notice.manage','预览公告受众',3,'ACTIVE','notices@engagement.notices.audience-preview',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(78,'notices','engagement.notices.create','engagement.notice.manage','保存公告草稿',4,'ACTIVE','notices@engagement.notices.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(79,'notices','engagement.notices.create-revision','engagement.notice.manage','创建下一版公告草稿',5,'ACTIVE','notices@engagement.notices.create-revision',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(80,'notices','engagement.notices.decide','engagement.notice.publish','公告审批决定',6,'ACTIVE','notices@engagement.notices.decide',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(81,'notices','engagement.notices.publish-approved','engagement.notice.publish','发布已批准公告',7,'ACTIVE','notices@engagement.notices.publish-approved',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(82,'notices','engagement.notices.remind','engagement.notice.manage','催阅未读受众',8,'ACTIVE','notices@engagement.notices.remind',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(83,'notices','engagement.notices.restore','engagement.notice.manage','恢复公告',9,'ACTIVE','notices@engagement.notices.restore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(84,'notices','engagement.notices.restore-trash','engagement.notice.manage','从回收站恢复公告',10,'ACTIVE','notices@engagement.notices.restore-trash',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(85,'notices','engagement.notices.retract','engagement.notice.publish','撤回公告',11,'ACTIVE','notices@engagement.notices.retract',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(86,'notices','engagement.notices.schedule','engagement.notice.publish','安排公告发布时间',12,'ACTIVE','notices@engagement.notices.schedule',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(87,'notices','engagement.notices.schedule.cancel','engagement.notice.publish','取消公告定时发布',13,'ACTIVE','notices@engagement.notices.schedule.cancel',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(88,'notices','engagement.notices.submit','engagement.notice.manage','提交公告审批',14,'ACTIVE','notices@engagement.notices.submit',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(89,'notices','engagement.notices.trash','engagement.notice.manage','移入回收站',15,'ACTIVE','notices@engagement.notices.trash',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(90,'notices','engagement.notices.update','engagement.notice.manage','保存公告草稿',16,'ACTIVE','notices@engagement.notices.update',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(91,'notices','engagementNoticesAcknowledge','engagement.notice.read','确认公告',17,'ACTIVE','notices@engagementNoticesAcknowledge',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(92,'notifications','engagementNotificationsRead','notification.read','标记通知已读',1,'ACTIVE','notifications@engagementNotificationsRead',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(93,'notifications','notifications.delivery.dispatch','notification.delivery.manage','派发通知',2,'ACTIVE','notifications@notifications.delivery.dispatch',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(94,'notifications','notifications.delivery.retry','notification.delivery.manage','重试消息投递',3,'ACTIVE','notifications@notifications.delivery.retry',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(95,'notifications','notifications.template.create','notification.template.manage','新建通知模板',4,'ACTIVE','notifications@notifications.template.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(96,'overtime','overtime.policy.create','time.overtime.manage','新建加班规则版本',1,'ACTIVE','overtime@overtime.policy.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(97,'overtime','overtime.policy.retire','time.overtime.manage','停用加班规则版本',2,'ACTIVE','overtime@overtime.policy.retire',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(98,'overtime','overtime.request.approve','workflow.case.decide','审批加班申请',3,'ACTIVE','overtime@overtime.request.approve',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(99,'overtime','overtime.request.confirm','time.overtime.confirm','确认加班时长',4,'ACTIVE','overtime@overtime.request.confirm',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(100,'overtime','overtime.request.self','time.overtime.request','提交本人加班',5,'ACTIVE','overtime@overtime.request.self',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(101,'overtime','overtime.settlement.create','time.overtime.settle','结算加班',6,'ACTIVE','overtime@overtime.settlement.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(102,'payroll','payroll.compensation.create','payroll.compensation.manage','新增薪资档案版本',1,'ACTIVE','payroll@payroll.compensation.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(103,'payroll','payroll.item.create','payroll.configuration.manage','新增薪资项目',2,'ACTIVE','payroll@payroll.item.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(104,'payroll','payroll.item.retire','payroll.configuration.manage','停用薪资项目',3,'ACTIVE','payroll@payroll.item.retire',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(105,'payroll','payroll.item.version','payroll.configuration.manage','复制薪资项目为新版本',4,'ACTIVE','payroll@payroll.item.version',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(106,'payroll','payroll.rule-version.create','payroll.configuration.manage','创建薪酬规则版本',5,'ACTIVE','payroll@payroll.rule-version.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(107,'payroll','payroll.rule-version.publish','payroll.configuration.publish','发布薪酬规则版本',6,'ACTIVE','payroll@payroll.rule-version.publish',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(108,'payroll','payroll.rule-version.retire','payroll.configuration.manage','退役薪酬规则版本',7,'ACTIVE','payroll@payroll.rule-version.retire',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(109,'payroll','payroll.run.create','payroll.run.prepare','创建工资批次',8,'ACTIVE','payroll@payroll.run.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(110,'payroll','payroll.run.publish','payroll.run.publish','发布工资批次',9,'ACTIVE','payroll@payroll.run.publish',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(111,'payroll','payroll.run.review','payroll.run.review','复核工资批次',10,'ACTIVE','payroll@payroll.run.review',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(112,'payroll','payroll.scheme.create','payroll.configuration.manage','新建薪酬方案',11,'ACTIVE','payroll@payroll.scheme.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(113,'payroll-run-detail','payroll.run.detail.approve','payroll.run.approve','审批工资批次',1,'ACTIVE','payroll-run-detail@payroll.run.detail.approve',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(114,'payroll-run-detail','payroll.run.detail.assign-member','payroll.run.prepare','预分配工资批次成员',2,'ACTIVE','payroll-run-detail@payroll.run.detail.assign-member',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(115,'payroll-run-detail','payroll.run.detail.calculate','payroll.run.prepare','试算工资批次',3,'ACTIVE','payroll-run-detail@payroll.run.detail.calculate',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(116,'payroll-run-detail','payroll.run.detail.cancel','payroll.run.prepare','取消工资批次',4,'ACTIVE','payroll-run-detail@payroll.run.detail.cancel',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(117,'payroll-run-detail','payroll.run.detail.close','payroll.run.close','关闭工资批次',5,'ACTIVE','payroll-run-detail@payroll.run.detail.close',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(118,'payroll-run-detail','payroll.run.detail.correct','payroll.run.correct','创建冲正批次',6,'ACTIVE','payroll-run-detail@payroll.run.detail.correct',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(119,'payroll-run-detail','payroll.run.detail.lock-inputs','payroll.run.prepare','锁定计薪数据',7,'ACTIVE','payroll-run-detail@payroll.run.detail.lock-inputs',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(120,'payroll-run-detail','payroll.run.detail.mark-paid','payroll.run.close','登记工资发放',8,'ACTIVE','payroll-run-detail@payroll.run.detail.mark-paid',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(121,'payroll-run-detail','payroll.run.detail.publish','payroll.run.publish','发布工资批次',9,'ACTIVE','payroll-run-detail@payroll.run.detail.publish',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(122,'payroll-run-detail','payroll.run.detail.reopen','payroll.run.reopen','重开工资批次',10,'ACTIVE','payroll-run-detail@payroll.run.detail.reopen',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(123,'payroll-run-detail','payroll.run.detail.review','payroll.run.review','复核工资批次',11,'ACTIVE','payroll-run-detail@payroll.run.detail.review',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(124,'payroll-run-detail','payroll.run.detail.void-correction','payroll.run.correct','作废未支付更正',12,'ACTIVE','payroll-run-detail@payroll.run.detail.void-correction',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(125,'performance','performance.appeal.create','performance.appeal.manage','提交绩效申诉',1,'ACTIVE','performance@performance.appeal.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(126,'performance','performance.bonus-mapping.approve','performance.result.publish','审批绩效奖金映射',2,'ACTIVE','performance@performance.bonus-mapping.approve',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(127,'performance','performance.bonus-mapping.create','performance.result.publish','创建绩效奖金映射',3,'ACTIVE','performance@performance.bonus-mapping.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(128,'performance','performance.cycle.create','performance.cycle.manage','新建绩效周期',4,'ACTIVE','performance@performance.cycle.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(129,'performance','performance.cycle.publish','performance.result.publish','发布绩效结果',5,'ACTIVE','performance@performance.cycle.publish',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(130,'performance-cycle-detail','calibratePerformanceReview','performance.calibration.manage','校准绩效评估',1,'ACTIVE','performance-cycle-detail@calibratePerformanceReview',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(131,'performance-cycle-detail','performanceReviewsStore','performance.review.manage','新增绩效评估',2,'ACTIVE','performance-cycle-detail@performanceReviewsStore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(132,'performance-cycle-detail','performanceReviewsSubmit','performance.review.submit','提交绩效评估',3,'ACTIVE','performance-cycle-detail@performanceReviewsSubmit',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(133,'recruitment-candidates','recruitment.applications.create','recruitment.candidate.manage','新增应聘申请',1,'ACTIVE','recruitment-candidates@recruitment.applications.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(134,'recruitment-candidates','recruitment.candidates.convert','recruitment.candidate.convert','录用转入职',2,'ACTIVE','recruitment-candidates@recruitment.candidates.convert',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(135,'recruitment-candidates','recruitment.candidates.import','recruitment.candidate.import','导入候选人',3,'ACTIVE','recruitment-candidates@recruitment.candidates.import',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(136,'recruitment-candidates','recruitment.candidates.move.stage','recruitment.candidate.manage','推进候选人阶段',4,'ACTIVE','recruitment-candidates@recruitment.candidates.move.stage',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(137,'recruitment-candidates','recruitment.candidates.talent-pool','recruitment.talent-pool.manage','加入人才库',5,'ACTIVE','recruitment-candidates@recruitment.candidates.talent-pool',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(138,'recruitment-candidates','recruitment.offers.accept','recruitment.offer.accept','接受录用通知',6,'ACTIVE','recruitment-candidates@recruitment.offers.accept',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(139,'recruitment-candidates','recruitment.offers.create','recruitment.offer.manage','创建 Offer',7,'ACTIVE','recruitment-candidates@recruitment.offers.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(140,'recruitment-candidates-by-id','recruitmentCandidateCommunicationsStore','recruitment.communication.manage','记录候选人沟通',1,'ACTIVE','recruitment-candidates-by-id@recruitmentCandidateCommunicationsStore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(141,'recruitment-candidates-by-id','recruitmentCandidateEvaluationsStore','recruitment.evaluation.manage','记录候选人评估',2,'ACTIVE','recruitment-candidates-by-id@recruitmentCandidateEvaluationsStore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(142,'recruitment-candidates-by-id','recruitmentInterviewsStore','recruitment.interview.manage','安排候选人面试',3,'ACTIVE','recruitment-candidates-by-id@recruitmentInterviewsStore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(143,'recruitment-requests','publishRequisitionOpening','recruitment.requisition.manage','发布招聘职位',1,'ACTIVE','recruitment-requests@publishRequisitionOpening',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(144,'recruitment-requests','recruitment.requisitions.close','recruitment.requisition.manage','关闭招聘需求',2,'ACTIVE','recruitment-requests@recruitment.requisitions.close',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(145,'recruitment-requests','recruitment.requisitions.create','recruitment.requisition.manage','发起招聘需求',3,'ACTIVE','recruitment-requests@recruitment.requisitions.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(146,'recruitment-requests','recruitment.requisitions.update','recruitment.requisition.manage','修改招聘需求',4,'ACTIVE','recruitment-requests@recruitment.requisitions.update',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(147,'reports','reporting.subscription-execution.retry','reporting.report.read','重试订阅报表',1,'ACTIVE','reports@reporting.subscription-execution.retry',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(148,'reports','reportingExportsStore','reporting.export','创建报表导出',2,'ACTIVE','reports@reportingExportsStore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(149,'reports','reportingRun','reporting.report.read','运行报表',3,'ACTIVE','reports@reportingRun',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(150,'system-audit','platform.imports.commit','platform.import.job.manage','提交导入',1,'ACTIVE','system-audit@platform.imports.commit',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(151,'system-audit','platform.imports.retry','platform.import.job.manage','重试失败行',2,'ACTIVE','system-audit@platform.imports.retry',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(152,'system-audit','platform.imports.upload','platform.import.job.manage','上传导入文件',3,'ACTIVE','system-audit@platform.imports.upload',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(153,'system-audit','platform.imports.validate','platform.import.job.manage','校验导入文件',4,'ACTIVE','system-audit@platform.imports.validate',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(154,'system-audit','system.audit.export','iam.audit.export','导出安全审计',5,'ACTIVE','system-audit@system.audit.export',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(155,'system-pages','system.pages.configure-permissions','iam.page.bind-permission','配置页面权限',1,'ACTIVE','system-pages@system.pages.configure-permissions',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(156,'system-pages','system.pages.create','iam.page.create','新增页面节点',2,'ACTIVE','system-pages@system.pages.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(157,'system-pages','system.pages.delete','iam.page.delete','删除或退役页面',3,'ACTIVE','system-pages@system.pages.delete',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(158,'system-pages','system.pages.disable','iam.page.disable','停用页面',4,'ACTIVE','system-pages@system.pages.disable',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(159,'system-pages','system.pages.publish','iam.page.publish','发布页面',5,'ACTIVE','system-pages@system.pages.publish',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(160,'system-pages','system.pages.sync','iam.page.sync','同步页面资源',6,'ACTIVE','system-pages@system.pages.sync',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(161,'system-pages','system.pages.ui-permissions.manage','iam.page.bind-permission','维护页面业务权限',7,'ACTIVE','system-pages@system.pages.ui-permissions.manage',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(162,'system-pages','system.pages.update','iam.page.update','编辑页面元数据',8,'ACTIVE','system-pages@system.pages.update',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(163,'system-permissions','deleteAdminPermissionDraft','iam.permission.retire','删除权限草稿',1,'ACTIVE','system-permissions@deleteAdminPermissionDraft',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(164,'system-permissions','system.permissions.activate','iam.permission.activate','恢复权限资源',2,'ACTIVE','system-permissions@system.permissions.activate',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(165,'system-permissions','system.permissions.bind-page','iam.page.bind-permission','关联页面权限',3,'ACTIVE','system-permissions@system.permissions.bind-page',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(166,'system-permissions','system.permissions.create','iam.permission.create','新增权限资源',4,'ACTIVE','system-permissions@system.permissions.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(167,'system-permissions','system.permissions.retire','iam.permission.retire','停用权限资源',5,'ACTIVE','system-permissions@system.permissions.retire',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(168,'system-permissions','system.permissions.update','iam.permission.update','编辑权限元数据',6,'ACTIVE','system-permissions@system.permissions.update',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(169,'system-roles','system.roles.activate','iam.role.update','启用角色',1,'ACTIVE','system-roles@system.roles.activate',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(170,'system-roles','system.roles.copy','iam.role.copy','复制角色',2,'ACTIVE','system-roles@system.roles.copy',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(171,'system-roles','system.roles.create','iam.role.create','新增角色',3,'ACTIVE','system-roles@system.roles.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(172,'system-roles','system.roles.delete','iam.role.delete','删除角色',4,'ACTIVE','system-roles@system.roles.delete',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(173,'system-roles','system.roles.disable','iam.role.update','停用角色',5,'ACTIVE','system-roles@system.roles.disable',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(174,'system-roles','system.roles.members','iam.user.assign-roles','维护角色成员',6,'ACTIVE','system-roles@system.roles.members',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(175,'system-roles','system.roles.rename','iam.role.update','重命名角色',7,'ACTIVE','system-roles@system.roles.rename',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(176,'system-roles','system.roles.save-authorization','iam.role.authorize','保存角色授权',8,'ACTIVE','system-roles@system.roles.save-authorization',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(177,'system-settings','system.settings.calendar.publish','time.calendar.manage','发布工作日历',1,'ACTIVE','system-settings@system.settings.calendar.publish',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(178,'system-settings','system.settings.company-profile.save','system.settings.manage','保存公司资料',2,'ACTIVE','system-settings@system.settings.company-profile.save',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(179,'system-settings','system.settings.dictionary.update','system.dictionary.manage','保存字典项',3,'ACTIVE','system-settings@system.settings.dictionary.update',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(180,'system-settings','system.settings.feature.update','platform.feature.manage','变更功能开关',4,'ACTIVE','system-settings@system.settings.feature.update',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(181,'system-settings','system.settings.parameter.update','system.parameter.manage','保存系统参数',5,'ACTIVE','system-settings@system.settings.parameter.update',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(182,'system-users','system.users.assign.roles','iam.user.assign-roles','分配角色',1,'ACTIVE','system-users@system.users.assign.roles',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(183,'system-users','system.users.create','iam.user.create','新增用户',2,'ACTIVE','system-users@system.users.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(184,'system-users','system.users.disable','iam.user.disable','停用用户',3,'ACTIVE','system-users@system.users.disable',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(185,'system-users','system.users.edit','iam.user.update','编辑用户',4,'ACTIVE','system-users@system.users.edit',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(186,'system-users','system.users.enable','iam.user.update','启用用户',5,'ACTIVE','system-users@system.users.enable',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(187,'system-users','system.users.reset-password','iam.user.reset-password','重置密码',6,'ACTIVE','system-users@system.users.reset-password',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(188,'system-users','system.users.revoke-sessions','iam.user.revoke-session','撤销全部会话',7,'ACTIVE','system-users@system.users.revoke-sessions',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(189,'training','training.courses.update','training.course.manage','更新培训课程',1,'ACTIVE','training@training.courses.update',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(190,'training','training.enrollments.cancel','training.enrollment.manage','取消培训报名',2,'ACTIVE','training@training.enrollments.cancel',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(191,'training','training.exam.attempt','training.exam.manage','提交培训考试',3,'ACTIVE','training@training.exam.attempt',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(192,'training','training.program.create','training.program.manage','新建培训项目',4,'ACTIVE','training@training.program.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(193,'training','training.programs.update','training.program.manage','更新培训项目',5,'ACTIVE','training@training.programs.update',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(194,'training','training.sessions.update','training.session.manage','更新培训场次',6,'ACTIVE','training@training.sessions.update',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(195,'training','trainingCoursesStore','training.course.manage','新增培训课程',7,'ACTIVE','training@trainingCoursesStore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(196,'training','trainingEnrollmentsComplete','training.completion.manage','完成培训报名',8,'ACTIVE','training@trainingEnrollmentsComplete',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(197,'training','trainingEnrollmentsStore','training.enrollment.manage','新增培训报名',9,'ACTIVE','training@trainingEnrollmentsStore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(198,'training','trainingExamsPublish','training.exam.manage','发布培训考试',10,'ACTIVE','training@trainingExamsPublish',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(199,'training','trainingExamsStore','training.exam.manage','新增培训考试',11,'ACTIVE','training@trainingExamsStore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(200,'training','trainingFeedbackStore','training.feedback.manage','提交培训反馈',12,'ACTIVE','training@trainingFeedbackStore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(201,'training','trainingPlansStore','training.plan.manage','新增培训计划',13,'ACTIVE','training@trainingPlansStore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(202,'training','trainingSessionCheckinsStore','training.checkin.manage','培训签到',14,'ACTIVE','training@trainingSessionCheckinsStore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(203,'training','trainingSessionsStore','training.session.manage','新增培训场次',15,'ACTIVE','training@trainingSessionsStore',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(204,'travel','travel.expense.claim','time.travel.expense.manage','登记出差费用',1,'ACTIVE','travel@travel.expense.claim',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(205,'travel','travel.policy.publish','time.travel.policy.manage','发布差旅政策',2,'ACTIVE','travel@travel.policy.publish',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(206,'travel','travel.request.approve','time.travel.approve','审批出差申请',3,'ACTIVE','travel@travel.request.approve',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(207,'travel','travel.request.cancel','time.travel.request','取消出差申请',4,'ACTIVE','travel@travel.request.cancel',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(208,'travel','travel.request.change','time.travel.request','申请出差变更',5,'ACTIVE','travel@travel.request.change',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(209,'travel','travel.request.create','time.travel.request','申请出差',6,'ACTIVE','travel@travel.request.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(210,'workflow','workflow.case.decide','workflow.case.decide','处理审批决定',1,'ACTIVE','workflow@workflow.case.decide',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(211,'workflow','workflow.case.withdraw','workflow.case.create','撤回审批事项',2,'ACTIVE','workflow@workflow.case.withdraw',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(212,'workflow','workflow.effect.retry','workflow.case.admin','重试失效效果',3,'ACTIVE','workflow@workflow.effect.retry',1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(213,'workflow','workflow.template.version.create','workflow.template.manage','新建流程模板版本',4,'ACTIVE','workflow@workflow.template.version.create',1,'2026-12-30 22:54:48','2026-12-30 22:54:48');
/*!40000 ALTER TABLE `iam_page_actions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `iam_pages`
--

DROP TABLE IF EXISTS `iam_pages`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `iam_pages` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `page_code` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `node_type` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `parent_id` bigint unsigned DEFAULT NULL,
  `route_key` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `component_key` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name_zh` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `icon_key` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `description` text COLLATE utf8mb4_unicode_ci,
  `sort_order` int NOT NULL DEFAULT '0',
  `menu_visible` tinyint(1) NOT NULL DEFAULT '1',
  `state` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `required_read_code` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `detail_of` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `protected` tinyint(1) NOT NULL DEFAULT '0',
  `origin` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CATALOG',
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_by` bigint unsigned DEFAULT NULL,
  `updated_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `iam_pages_page_code_unique` (`page_code`),
  KEY `iam_pages_node_state_idx` (`node_type`,`state`),
  KEY `iam_pages_parent_sort_idx` (`parent_id`,`sort_order`),
  KEY `iam_pages_parent_id_index` (`parent_id`),
  KEY `iam_pages_detail_of_index` (`detail_of`),
  KEY `iam_pages_origin_idx` (`origin`)
) ENGINE=InnoDB AUTO_INCREMENT=56 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `iam_pages`
--

LOCK TABLES `iam_pages` WRITE;
/*!40000 ALTER TABLE `iam_pages` DISABLE KEYS */;
INSERT INTO `iam_pages` VALUES (1,'menu-group-0853bf3c01440ea8','DIRECTORY',NULL,NULL,NULL,'仪表盘','DataAnalysis',NULL,1,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(2,'menu-group-81921395adbe0a05','DIRECTORY',NULL,NULL,NULL,'报表中心','Document',NULL,7,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(3,'menu-group-f60282c6d68918d5','DIRECTORY',NULL,NULL,NULL,'员工档案','User',NULL,16,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(4,'menu-group-5635374f91ba9726','DIRECTORY',NULL,NULL,NULL,'部门管理','Share',NULL,27,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(5,'menu-group-71fbda0312128420','DIRECTORY',NULL,NULL,NULL,'岗位管理','Briefcase',NULL,33,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(6,'menu-group-a88316fab089cc26','DIRECTORY',NULL,NULL,NULL,'劳动合同','Files',NULL,48,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(7,'menu-group-f4ba5f5964570996','DIRECTORY',NULL,NULL,NULL,'考勤打卡','Clock',NULL,55,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(8,'menu-group-0fd48c54661913df','DIRECTORY',NULL,NULL,NULL,'请假管理','Calendar',NULL,65,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(9,'menu-group-cf89a18a21ce0b27','DIRECTORY',NULL,NULL,NULL,'加班管理','Timer',NULL,73,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(10,'menu-group-0bda9371ce1a6ec6','DIRECTORY',NULL,NULL,NULL,'出差管理','Van',NULL,79,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(11,'menu-group-81a6855ccf0025ef','DIRECTORY',NULL,NULL,NULL,'薪资管理','Money',NULL,86,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(12,'menu-group-c43daa1f17a2e7af','DIRECTORY',NULL,NULL,NULL,'绩效考核','TrendCharts',NULL,98,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(13,'menu-group-848b1b96e1e8429b','DIRECTORY',NULL,NULL,NULL,'系统管理','Lock',NULL,101,1,'ACTIVE',NULL,NULL,1,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(14,'menu-group-e8e3a9f93f1f3cd8','DIRECTORY',NULL,NULL,NULL,'招聘需求','Search',NULL,108,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(15,'menu-group-ea62aaa5589f6e5d','DIRECTORY',NULL,NULL,NULL,'候选人','UserFilled',NULL,115,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(16,'menu-group-a9a72d3eb2261a6a','DIRECTORY',NULL,NULL,NULL,'培训管理','Reading',NULL,125,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(17,'menu-group-f6c1ea9591de8b37','DIRECTORY',NULL,NULL,NULL,'公告通知','Bell',NULL,134,1,'ACTIVE',NULL,NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(18,'account','governance',13,'account','account','登录与账号安全','Lock',NULL,101,1,'ACTIVE','iam.session.manage',NULL,1,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(19,'attendance','workspace',7,'attendance','attendance/index','员工考勤','Clock',NULL,55,1,'ACTIVE','time.attendance.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(20,'benefits','governance',13,'benefits','benefits','社保公积金与福利','Lock',NULL,110,1,'ACTIVE','benefit.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(21,'dashboard','workspace',1,'dashboard','dashboard/index','首页看板','DataAnalysis',NULL,1,1,'ACTIVE','reporting.dashboard.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(22,'employee-detail','detail',NULL,'employee-detail','hr/employees/by-id','员工档案详情',NULL,NULL,5,0,'ACTIVE','people.employee.read','hr-employees',0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(23,'forbidden','base',NULL,'forbidden','base/ForbiddenView','无权访问',NULL,NULL,6,0,'ACTIVE','public',NULL,1,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(24,'hr-contracts','workspace',6,'hr-contracts','hr/contracts/index','合同台账','Files',NULL,48,1,'ACTIVE','people.contract.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(25,'hr-contracts-by-id','detail',NULL,'hr-contracts-by-id','hr/contracts/by-id','合同台账详情',NULL,NULL,8,0,'ACTIVE','people.contract.read','hr-contracts',0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(26,'hr-departments','workspace',4,'hr-departments','hr/departments/index','组织架构树','Share',NULL,27,1,'ACTIVE','org.unit.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(27,'hr-employees','workspace',3,'hr-employees','hr/employees/index','员工列表','User',NULL,16,1,'ACTIVE','people.employee.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(28,'hr-movements','workspace',3,'hr-movements','hr/movements/index','异动列表','User',NULL,39,1,'ACTIVE','lifecycle.case.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(29,'hr-movements-by-id','detail',NULL,'hr-movements-by-id','hr/movements/by-id','异动审批详情',NULL,NULL,12,0,'ACTIVE','lifecycle.case.read','hr-movements',0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(30,'hr-positions','workspace',5,'hr-positions','hr/positions/index','岗位目录','Briefcase',NULL,33,1,'ACTIVE','org.position.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(31,'leave','workspace',8,'leave','leave/index','请假管理','Calendar',NULL,65,1,'ACTIVE','time.leave.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(32,'login','base',NULL,'login','base/LoginView','登录',NULL,NULL,15,0,'ACTIVE','public',NULL,1,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(33,'not-found','base',NULL,'not-found','base/NotFoundView','页面不存在',NULL,NULL,16,0,'ACTIVE','public',NULL,1,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(34,'notices','workspace',17,'notices','notices/index','公告列表','Bell',NULL,134,1,'ACTIVE','engagement.notice.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(35,'notifications','governance',13,'notifications','notifications','消息与通知中心','Lock',NULL,113,1,'ACTIVE','notification.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(36,'overtime','workspace',9,'overtime','overtime/index','加班管理','Timer',NULL,73,1,'ACTIVE','time.overtime.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(37,'payroll','workspace',11,'payroll','payroll/workspace','薪资概览','Money',NULL,86,1,'ACTIVE','payroll.run.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(38,'payroll-run-detail','detail',NULL,'payroll-run-detail','payroll/runs/by-id','薪资批次详情',NULL,NULL,21,0,'ACTIVE','payroll.run.read','payroll',0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(39,'performance','workspace',12,'performance','performance/index','绩效周期','TrendCharts',NULL,98,1,'ACTIVE','performance.cycle.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(40,'performance-cycle-detail','detail',NULL,'performance-cycle-detail','performance/cycles/by-id','绩效周期详情',NULL,NULL,23,0,'ACTIVE','performance.cycle.read','performance',0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(41,'recruitment-candidates','workspace',15,'recruitment-candidates','recruitment/candidates/index','候选人列表','UserFilled',NULL,115,1,'ACTIVE','recruitment.candidate.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(42,'recruitment-candidates-by-id','detail',NULL,'recruitment-candidates-by-id','recruitment/candidates/by-id','候选人详情',NULL,NULL,25,0,'ACTIVE','recruitment.candidate.read','recruitment-candidates',0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(43,'recruitment-requests','workspace',14,'recruitment-requests','recruitment/requests/index','招聘需求列表','Search',NULL,108,1,'ACTIVE','recruitment.requisition.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(44,'reports','workspace',2,'reports','reports/index','报表目录','Document',NULL,7,1,'ACTIVE','reporting.report.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(45,'system-audit','governance',13,'system-audit','system/system-audit','日志审计与运维','Lock',NULL,114,1,'ACTIVE','iam.audit.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(46,'system-pages','governance',13,'system-pages','system/system-pages','页面管理','Lock',NULL,104,1,'ACTIVE','iam.page.read',NULL,1,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(47,'system-permissions','governance',13,'system-permissions','system/system-permissions','权限管理','Lock',NULL,105,1,'ACTIVE','iam.permission.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(48,'system-roles','governance',13,'system-roles','system/system-roles','角色管理','Lock',NULL,103,1,'ACTIVE','iam.role.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(49,'system-settings','governance',13,'system-settings','system/system-settings','公司设置','Lock',NULL,112,1,'ACTIVE','platform.settings.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(50,'system-users','governance',13,'system-users','system/system-users','用户管理','Lock',NULL,102,1,'ACTIVE','iam.user.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(51,'training','workspace',16,'training','training/index','培训计划','Reading',NULL,125,1,'ACTIVE','training.program.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(52,'travel','workspace',10,'travel','travel/index','出差管理','Van',NULL,79,1,'ACTIVE','time.travel.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(53,'workflow','governance',13,'workflow','workflow','审批流程中心','Lock',NULL,108,1,'ACTIVE','workflow.case.read',NULL,0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(54,'workflow-case-detail','detail',NULL,'workflow-case-detail','workflow/cases/by-id','审批事项详情',NULL,NULL,37,0,'ACTIVE','workflow.case.read','workflow',0,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(55,'workspace','base',NULL,'workspace','base/WorkspaceView','工作台',NULL,NULL,38,0,'ACTIVE','iam.session.manage',NULL,1,'CATALOG',1,NULL,NULL,'2026-12-30 22:54:48','2026-12-30 22:54:48');
/*!40000 ALTER TABLE `iam_pages` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `iam_ui_permissions`
--

DROP TABLE IF EXISTS `iam_ui_permissions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `iam_ui_permissions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `permission_key` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `operation_key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `page_code` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `origin` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'COMPILED',
  `kind` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `label_zh` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `operation_label_zh` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `responsibility_zh` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sort_order` int NOT NULL DEFAULT '0',
  `state` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `catalog_version` bigint unsigned NOT NULL DEFAULT '0',
  `source_hash` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `configured` tinyint(1) NOT NULL DEFAULT '1',
  `label_zh_override` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `operation_label_zh_override` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `responsibility_zh_override` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sort_order_override` int DEFAULT NULL,
  `source_present` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `iam_ui_permission_definition_unique` (`permission_key`,`operation_key`),
  KEY `iam_ui_permissions_page_sort_idx` (`page_code`,`sort_order`),
  KEY `iam_ui_permissions_state_version_idx` (`state`,`catalog_version`),
  KEY `iam_ui_permissions_origin_index` (`origin`),
  CONSTRAINT `iam_ui_permissions_page_foreign` FOREIGN KEY (`page_code`) REFERENCES `iam_pages` (`page_code`)
) ENGINE=InnoDB AUTO_INCREMENT=147 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `iam_ui_permissions`
--

LOCK TABLES `iam_ui_permissions` WRITE;
/*!40000 ALTER TABLE `iam_ui_permissions` DISABLE KEYS */;
INSERT INTO `iam_ui_permissions` VALUES (1,'time.attendance','create','attendance','COMPILED','TAB','考勤管理','登记考勤','维护考勤记录、班次和设备',80,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(2,'time.attendance','delete','attendance','COMPILED','TAB','考勤管理','删除记录','维护考勤记录、班次和设备',80,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(3,'time.attendance','export','attendance','COMPILED','TAB','考勤管理','导出考勤','维护考勤记录、班次和设备',80,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(4,'time.attendance','import','attendance','COMPILED','TAB','考勤管理','导入考勤','维护考勤记录、班次和设备',80,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(5,'time.attendance','read','attendance','COMPILED','TAB','考勤管理','查看考勤','维护考勤记录、班次和设备',80,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(6,'time.attendance','update','attendance','COMPILED','TAB','考勤管理','修正考勤','维护考勤记录、班次和设备',80,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(7,'benefits.plan','create','benefits','COMPILED','RESOURCE','社保福利','新增方案','管理福利方案和缴纳记录',170,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(8,'benefits.plan','delete','benefits','COMPILED','RESOURCE','社保福利','冲销记录','管理福利方案和缴纳记录',170,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(9,'benefits.plan','read','benefits','COMPILED','RESOURCE','社保福利','查看福利','管理福利方案和缴纳记录',170,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(10,'benefits.plan','update','benefits','COMPILED','RESOURCE','社保福利','编辑福利','管理福利方案和缴纳记录',170,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(11,'people.employee.detail','create','employee-detail','COMPILED','RESOURCE','员工档案详情','新增明细','维护员工教育、经历、联系人和证件信息',20,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(12,'people.employee.detail','delete','employee-detail','COMPILED','RESOURCE','员工档案详情','删除明细','维护员工教育、经历、联系人和证件信息',20,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(13,'people.employee.detail','read','employee-detail','COMPILED','RESOURCE','员工档案详情','查看详情','维护员工教育、经历、联系人和证件信息',20,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(14,'people.employee.detail','update','employee-detail','COMPILED','RESOURCE','员工档案详情','编辑明细','维护员工教育、经历、联系人和证件信息',20,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(15,'people.contract','archive','hr-contracts','COMPILED','RESOURCE','合同台账','归档合同','维护合同台账和合同详情',60,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(16,'people.contract','create','hr-contracts','COMPILED','RESOURCE','合同台账','新增合同','维护合同台账和合同详情',60,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(17,'people.contract','create_template','hr-contracts','COMPILED','RESOURCE','合同台账','新建合同模板','维护合同台账和合同详情',60,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(18,'people.contract','publish_template','hr-contracts','COMPILED','RESOURCE','合同台账','发布合同模板','维护合同台账和合同详情',60,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(19,'people.contract','read','hr-contracts','COMPILED','RESOURCE','合同台账','查看合同','维护合同台账和合同详情',60,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(20,'people.contract','update','hr-contracts','COMPILED','RESOURCE','合同台账','编辑合同','维护合同台账和合同详情',60,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(21,'people.contract.detail','read','hr-contracts-by-id','COMPILED','RESOURCE','合同详情','查看合同详情','查看和续签合同',70,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(22,'people.contract.detail','update','hr-contracts-by-id','COMPILED','RESOURCE','合同详情','续签合同','查看和续签合同',70,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(23,'people.department','create','hr-departments','COMPILED','RESOURCE','部门与组织','新增部门','维护组织树和部门成员',30,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(24,'people.department','delete','hr-departments','COMPILED','RESOURCE','部门与组织','移除成员','维护组织树和部门成员',30,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(25,'people.department','export','hr-departments','COMPILED','RESOURCE','部门与组织','导出组织','维护组织树和部门成员',30,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(26,'people.department','read','hr-departments','COMPILED','RESOURCE','部门与组织','查看组织','维护组织树和部门成员',30,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(27,'people.department','update','hr-departments','COMPILED','RESOURCE','部门与组织','编辑部门','维护组织树和部门成员',30,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(28,'people.employee','create','hr-employees','COMPILED','RESOURCE','员工档案','新增员工','查看、新增和维护员工档案',10,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(29,'people.employee','delete','hr-employees','COMPILED','RESOURCE','员工档案','归档员工','查看、新增和维护员工档案',10,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(30,'people.employee','export','hr-employees','COMPILED','RESOURCE','员工档案','导出员工','查看、新增和维护员工档案',10,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(31,'people.employee','import','hr-employees','COMPILED','RESOURCE','员工档案','导入员工','查看、新增和维护员工档案',10,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(32,'people.employee','read','hr-employees','COMPILED','RESOURCE','员工档案','查看档案','查看、新增和维护员工档案',10,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(33,'people.employee','restore','hr-employees','COMPILED','RESOURCE','员工档案','恢复员工','查看、新增和维护员工档案',10,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(34,'people.employee','update','hr-employees','COMPILED','RESOURCE','员工档案','编辑员工','查看、新增和维护员工档案',10,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(35,'people.movement','approve','hr-movements','COMPILED','RESOURCE','员工异动','审批异动','发起、审核和跟踪员工异动',50,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(36,'people.movement','create','hr-movements','COMPILED','RESOURCE','员工异动','发起异动','发起、审核和跟踪员工异动',50,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(37,'people.movement','read','hr-movements','COMPILED','RESOURCE','员工异动','查看异动','发起、审核和跟踪员工异动',50,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(38,'people.movement','update','hr-movements','COMPILED','RESOURCE','员工异动','编辑异动','发起、审核和跟踪员工异动',50,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(39,'people.position','create','hr-positions','COMPILED','RESOURCE','岗位目录','新增岗位','维护岗位、职级和任职要求',40,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(40,'people.position','export','hr-positions','COMPILED','RESOURCE','岗位目录','导出岗位','维护岗位、职级和任职要求',40,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(41,'people.position','import','hr-positions','COMPILED','RESOURCE','岗位目录','导入岗位','维护岗位、职级和任职要求',40,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(42,'people.position','read','hr-positions','COMPILED','RESOURCE','岗位目录','查看岗位','维护岗位、职级和任职要求',40,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(43,'people.position','update','hr-positions','COMPILED','RESOURCE','岗位目录','编辑岗位','维护岗位、职级和任职要求',40,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(44,'time.leave','approve','leave','COMPILED','TAB','请假管理','审批请假','管理请假申请和余额',90,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(45,'time.leave','create','leave','COMPILED','TAB','请假管理','代申请请假','管理请假申请和余额',90,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(46,'time.leave','delete','leave','COMPILED','TAB','请假管理','撤回或销假','管理请假申请和余额',90,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(47,'time.leave','read','leave','COMPILED','TAB','请假管理','查看请假','管理请假申请和余额',90,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(48,'time.leave','update','leave','COMPILED','TAB','请假管理','调整请假','管理请假申请和余额',90,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(49,'nav.directory.entry.6f53b128fb8b24415060d6dcc734037ebc3cd656200f5f91af8f3e0b0567f82e','read','menu-group-0853bf3c01440ea8','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',1,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(50,'nav.directory.entry.27ab0e0ec329ca6656d25f05af8e4b68f66d09a26384004b9596ffb8a64f9d17','read','menu-group-0bda9371ce1a6ec6','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',79,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(51,'nav.directory.entry.b83898e717b6477be54ddc2b3932f552df232ad35ddc1260f7dba1e3327f3c76','read','menu-group-0fd48c54661913df','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',65,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(52,'nav.directory.entry.e990e87f0e30c5603f0c37ff9f533f32fecb953cd400529ec2d191dc89d7aec6','read','menu-group-5635374f91ba9726','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',27,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:48','2026-12-30 22:54:48'),(53,'nav.directory.entry.f1c6df63fbf73dee62cd1a080c6af043c67e5b400663f0368cb95062b5f2f2f8','read','menu-group-71fbda0312128420','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',33,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(54,'nav.directory.entry.5516665e057fca7739383ef85ba1e83627bea679148aa28720fb78c03c3577e7','read','menu-group-81921395adbe0a05','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',7,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(55,'nav.directory.entry.cf54dc91d23a8db6001227df456e2dd859d22cb1572d7b7cd5ba9f79eefbf5a1','read','menu-group-81a6855ccf0025ef','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',86,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(56,'nav.directory.entry.37baa88b9347cdf08c84a52cd5543dac619b508e9af71f08c90ef2ab7dd0f75e','read','menu-group-848b1b96e1e8429b','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',101,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(57,'nav.directory.entry.5dd392c79dcecfed821164a1078d2fb2cfa567318d77125cca0d0ae1381b6c70','read','menu-group-a88316fab089cc26','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',48,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(58,'nav.directory.entry.99b8f9470be27f3ba1a9bf4cf665bb654f7d61e922ec7511ad9807d2b8ed42e3','read','menu-group-a9a72d3eb2261a6a','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',125,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(59,'nav.directory.entry.a60e0a09df97dd0742802967d0f78dafc9ccd9872d0f78ded921ea9332258acf','read','menu-group-c43daa1f17a2e7af','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',98,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(60,'nav.directory.entry.a98c0e10a02757868c21960a2582e7d76aeef59dcef6a5ed086bd06ab528ae01','read','menu-group-cf89a18a21ce0b27','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',73,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(61,'nav.directory.entry.5515aa17d73c82ebdb19f512bf9f2210311bdb8d083a44edcaf37953ec2683fe','read','menu-group-e8e3a9f93f1f3cd8','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',108,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(62,'nav.directory.entry.2ba47f2ab6e23d922cab5a6d138cfd4adbb1e74fa2cc662f60e00bd549849522','read','menu-group-ea62aaa5589f6e5d','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',115,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(63,'nav.directory.entry.a5e16b84a78c2c8d18c1000c3b4055f2adf84b95ce15b9b01b71de365d655c94','read','menu-group-f4ba5f5964570996','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',55,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(64,'nav.directory.entry.4efea6061530bfc732e80c2a67879f834254326382e378c40fd090a57d1c4eac','read','menu-group-f60282c6d68918d5','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',16,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(65,'nav.directory.entry.ae3ccbdf2e23941b4d8df5e4a651e549dfcbd57fc8183e70954eb0d6dfd72adf','read','menu-group-f6c1ea9591de8b37','COMPILED','DIRECTORY','显示目录入口','显示目录入口','控制目录入口的显示',134,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(66,'platform.notice','archive','notices','COMPILED','RESOURCE','公告管理','归档公告','管理公告的发布和归档',180,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(67,'platform.notice','create','notices','COMPILED','RESOURCE','公告管理','新建公告','管理公告的发布和归档',180,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(68,'platform.notice','delete','notices','COMPILED','RESOURCE','公告管理','移入回收站','管理公告的发布和归档',180,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(69,'platform.notice','publish','notices','COMPILED','RESOURCE','公告管理','发布公告','管理公告的发布和归档',180,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(70,'platform.notice','read','notices','COMPILED','RESOURCE','公告管理','查看公告','管理公告的发布和归档',180,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(71,'platform.notice','update','notices','COMPILED','RESOURCE','公告管理','编辑公告','管理公告的发布和归档',180,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(72,'platform.notification.delivery','create','notifications','COMPILED','SECTION','通知投递','派发通知','查看、派发和重试通知投递',241,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(73,'platform.notification.delivery','read','notifications','COMPILED','SECTION','通知投递','查看投递','查看、派发和重试通知投递',241,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(74,'platform.notification.delivery','update','notifications','COMPILED','SECTION','通知投递','重试投递','查看、派发和重试通知投递',241,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(75,'platform.notification.template','create','notifications','COMPILED','SECTION','通知模板','新建模板','查看和新建通知模板',242,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(76,'platform.notification.template','read','notifications','COMPILED','SECTION','通知模板','查看模板','查看和新建通知模板',242,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(77,'time.overtime','approve','overtime','COMPILED','TAB','加班管理','审批加班','管理加班审批和结算',100,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(78,'time.overtime','create','overtime','COMPILED','TAB','加班管理','登记加班','管理加班审批和结算',100,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(79,'time.overtime','read','overtime','COMPILED','TAB','加班管理','查看加班','管理加班审批和结算',100,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(80,'time.overtime','update','overtime','COMPILED','TAB','加班管理','编辑加班','管理加班审批和结算',100,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(81,'payroll.run','approve','payroll','COMPILED','RESOURCE','薪资批次','审批薪资','管理薪资核算、发布和修正',150,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(82,'payroll.run','create','payroll','COMPILED','RESOURCE','薪资批次','创建批次','管理薪资核算、发布和修正',150,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(83,'payroll.run','publish','payroll','COMPILED','RESOURCE','薪资批次','发布薪资','管理薪资核算、发布和修正',150,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(84,'payroll.run','read','payroll','COMPILED','RESOURCE','薪资批次','查看薪资','管理薪资核算、发布和修正',150,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(85,'payroll.run','update','payroll','COMPILED','RESOURCE','薪资批次','编辑批次','管理薪资核算、发布和修正',150,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(86,'payroll.run.detail','publish','payroll-run-detail','COMPILED','RESOURCE','薪资批次详情','发布批次','查看和修正薪资批次',160,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(87,'payroll.run.detail','read','payroll-run-detail','COMPILED','RESOURCE','薪资批次详情','查看详情','查看和修正薪资批次',160,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(88,'payroll.run.detail','update','payroll-run-detail','COMPILED','RESOURCE','薪资批次详情','修正批次','查看和修正薪资批次',160,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(89,'talent.performance','approve','performance','COMPILED','RESOURCE','绩效管理','审核绩效','管理绩效周期和结果',120,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(90,'talent.performance','create','performance','COMPILED','RESOURCE','绩效管理','创建绩效','管理绩效周期和结果',120,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(91,'talent.performance','publish','performance','COMPILED','RESOURCE','绩效管理','发布绩效','管理绩效周期和结果',120,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(92,'talent.performance','read','performance','COMPILED','RESOURCE','绩效管理','查看绩效','管理绩效周期和结果',120,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(93,'talent.performance','update','performance','COMPILED','RESOURCE','绩效管理','编辑绩效','管理绩效周期和结果',120,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(94,'talent.recruitment','approve','recruitment-candidates','COMPILED','RESOURCE','招聘管理','审批录用','管理招聘需求、候选人和录用',130,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(95,'talent.recruitment','create','recruitment-candidates','COMPILED','RESOURCE','招聘管理','新增候选人','管理招聘需求、候选人和录用',130,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(96,'talent.recruitment','read','recruitment-candidates','COMPILED','RESOURCE','招聘管理','查看招聘','管理招聘需求、候选人和录用',130,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(97,'talent.recruitment','update','recruitment-candidates','COMPILED','RESOURCE','招聘管理','推进候选人','管理招聘需求、候选人和录用',130,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(98,'reporting.report','export','reports','COMPILED','RESOURCE','报表中心','导出报表','运行和导出报表',250,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(99,'reporting.report','read','reports','COMPILED','RESOURCE','报表中心','查看报表','运行和导出报表',250,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(100,'platform.audit','export','system-audit','COMPILED','SECTION','审计日志','导出审计','查看和导出审计记录',240,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(101,'platform.audit','read','system-audit','COMPILED','SECTION','审计日志','查看审计','查看和导出审计记录',240,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(102,'platform.system-pages','create','system-pages','COMPILED','TAB','页面管理','新增页面','维护页面目录和发布状态',200,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(103,'platform.system-pages','deactivate','system-pages','COMPILED','TAB','页面管理','停用页面','维护页面目录和发布状态',200,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(104,'platform.system-pages','publish','system-pages','COMPILED','TAB','页面管理','发布页面','维护页面目录和发布状态',200,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(105,'platform.system-pages','read','system-pages','COMPILED','TAB','页面管理','查看页面','维护页面目录和发布状态',200,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(106,'platform.system-pages','update','system-pages','COMPILED','TAB','页面管理','编辑页面','维护页面目录和发布状态',200,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(107,'platform.page-ui-permissions','create','system-pages','COMPILED','SECTION','页面业务权限','新增业务权限','维护页面注册的业务权限项和操作',205,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(108,'platform.page-ui-permissions','delete','system-pages','COMPILED','SECTION','页面业务权限','删除业务权限','维护页面注册的业务权限项和操作',205,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(109,'platform.page-ui-permissions','read','system-pages','COMPILED','SECTION','页面业务权限','查看业务权限','维护页面注册的业务权限项和操作',205,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(110,'platform.page-ui-permissions','update','system-pages','COMPILED','SECTION','页面业务权限','编辑业务权限','维护页面注册的业务权限项和操作',205,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(111,'platform.system-permissions','activate','system-permissions','COMPILED','TAB','权限管理','恢复权限','维护后端权限目录',210,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(112,'platform.system-permissions','create','system-permissions','COMPILED','TAB','权限管理','新增权限','维护后端权限目录',210,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(113,'platform.system-permissions','deactivate','system-permissions','COMPILED','TAB','权限管理','停用权限','维护后端权限目录',210,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(114,'platform.system-permissions','delete','system-permissions','COMPILED','TAB','权限管理','删除权限草稿','维护后端权限目录',210,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(115,'platform.system-permissions','read','system-permissions','COMPILED','TAB','权限管理','查看权限','维护后端权限目录',210,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(116,'platform.system-permissions','update','system-permissions','COMPILED','TAB','权限管理','编辑权限','维护后端权限目录',210,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(117,'platform.system-roles','activate','system-roles','COMPILED','TAB','角色管理','启用角色','维护角色、成员和授权',220,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(118,'platform.system-roles','assign','system-roles','COMPILED','TAB','角色管理','分配成员','维护角色、成员和授权',220,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(119,'platform.system-roles','create','system-roles','COMPILED','TAB','角色管理','新增角色','维护角色、成员和授权',220,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(120,'platform.system-roles','deactivate','system-roles','COMPILED','TAB','角色管理','停用角色','维护角色、成员和授权',220,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(121,'platform.system-roles','delete','system-roles','COMPILED','TAB','角色管理','删除角色','维护角色、成员和授权',220,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(122,'platform.system-roles','read','system-roles','COMPILED','TAB','角色管理','查看角色','维护角色、成员和授权',220,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(123,'platform.system-roles','update','system-roles','COMPILED','TAB','角色管理','编辑角色','维护角色、成员和授权',220,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(124,'platform.system-users','activate','system-users','COMPILED','TAB','用户管理','启用用户','维护账号、账号状态和会话',230,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(125,'platform.system-users','assign','system-users','COMPILED','TAB','用户管理','分配角色','维护账号、账号状态和会话',230,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(126,'platform.system-users','create','system-users','COMPILED','TAB','用户管理','新增用户','维护账号、账号状态和会话',230,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(127,'platform.system-users','deactivate','system-users','COMPILED','TAB','用户管理','停用用户','维护账号、账号状态和会话',230,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(128,'platform.system-users','read','system-users','COMPILED','TAB','用户管理','查看用户','维护账号、账号状态和会话',230,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(129,'platform.system-users','reset_password','system-users','COMPILED','TAB','用户管理','重置密码','维护账号、账号状态和会话',230,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(130,'platform.system-users','revoke_sessions','system-users','COMPILED','TAB','用户管理','撤销会话','维护账号、账号状态和会话',230,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(131,'platform.system-users','update','system-users','COMPILED','TAB','用户管理','编辑用户','维护账号、账号状态和会话',230,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(132,'talent.training','create','training','COMPILED','RESOURCE','培训管理','创建培训','管理培训项目、课程和考试',140,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(133,'talent.training','delete','training','COMPILED','RESOURCE','培训管理','取消报名','管理培训项目、课程和考试',140,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(134,'talent.training','publish','training','COMPILED','RESOURCE','培训管理','发布考试','管理培训项目、课程和考试',140,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(135,'talent.training','read','training','COMPILED','RESOURCE','培训管理','查看培训','管理培训项目、课程和考试',140,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(136,'talent.training','update','training','COMPILED','RESOURCE','培训管理','编辑培训','管理培训项目、课程和考试',140,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(137,'time.travel','approve','travel','COMPILED','RESOURCE','出差管理','审批出差','管理出差申请、政策和费用',110,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(138,'time.travel','create','travel','COMPILED','RESOURCE','出差管理','申请出差','管理出差申请、政策和费用',110,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(139,'time.travel','publish','travel','COMPILED','RESOURCE','出差管理','发布差旅政策','管理出差申请、政策和费用',110,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(140,'time.travel','read','travel','COMPILED','RESOURCE','出差管理','查看出差','管理出差申请、政策和费用',110,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(141,'time.travel','update','travel','COMPILED','RESOURCE','出差管理','变更出差','管理出差申请、政策和费用',110,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(142,'platform.workflow','approve','workflow','COMPILED','RESOURCE','审批流程','处理审批','管理审批模板、事项和效果重试',190,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(143,'platform.workflow','create','workflow','COMPILED','RESOURCE','审批流程','创建模板','管理审批模板、事项和效果重试',190,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(144,'platform.workflow','read','workflow','COMPILED','RESOURCE','审批流程','查看审批','管理审批模板、事项和效果重试',190,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(145,'platform.workflow','review','workflow','COMPILED','RESOURCE','审批流程','重试效果','管理审批模板、事项和效果重试',190,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49'),(146,'platform.workflow','update','workflow','COMPILED','RESOURCE','审批流程','撤回事项','管理审批模板、事项和效果重试',190,'ACTIVE',1,'620da0045d9c8375f7fd9cf667f77fd7cf89916ab5d7a26da4615ffeb1db28f9',1,NULL,NULL,NULL,NULL,1,'2026-12-30 22:54:49','2026-12-30 22:54:49');
/*!40000 ALTER TABLE `iam_ui_permissions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `idempotency_keys`
--

DROP TABLE IF EXISTS `idempotency_keys`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `idempotency_keys` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `principal_id` bigint unsigned NOT NULL,
  `scope` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `key` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `request_hash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `response_status` smallint unsigned DEFAULT NULL,
  `response_body_json` json DEFAULT NULL,
  `resource_type` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `resource_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `expires_at` timestamp NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idempotency_keys_principal_id_scope_key_unique` (`principal_id`,`scope`,`key`),
  KEY `idempotency_keys_status_expires_at_index` (`status`,`expires_at`),
  KEY `idempotency_keys_expires_at_index` (`expires_at`)
) ENGINE=InnoDB AUTO_INCREMENT=60 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `idempotency_keys`
--

LOCK TABLES `idempotency_keys` WRITE;
/*!40000 ALTER TABLE `idempotency_keys` DISABLE KEYS */;
INSERT INTO `idempotency_keys` VALUES (1,1,'POST:v1/users','r38-user-create','b595c7cb0281184d6ad979a0284b419a5d0d58ab17d4ccab9d731bd0e9f90569','COMPLETED',201,'{\"code\": \"CREATED\", \"data\": {\"id\": 8, \"status\": \"ACTIVE\", \"username\": \"ai_test_r38_user\", \"display_name\": \"AI_TEST_R38_USER\", \"employment_id\": null}, \"message\": \"Created\", \"request_id\": \"01MB4KNACNQ98MQVN3BM91ECFD\"}',NULL,NULL,'2026-12-31 23:13:14','2026-12-30 23:13:14'),(2,1,'POST:v1/users/{id}/disable','r38-user-disable','4937595197221d56e7a5df7b8a96c4ee6b6ca05d740a081892a84750888f54d9','COMPLETED',200,'{\"code\": \"OK\", \"data\": {\"id\": 8, \"status\": \"DISABLED\", \"auth_version\": 1, \"sessions_revoked\": 0}, \"message\": \"OK\", \"request_id\": \"01MB4KNAKKZGDQ95VD2HRE4HXN\"}',NULL,NULL,'2026-12-31 23:13:14','2026-12-30 23:13:14'),(3,1,'CMD:engagement.notice.create','r38-notice-var-1','5a3b1432a38cd3246aad8c6805224347bb3a4b9f394c93a03dcfaa6d5f4a9542','COMPLETED',201,'{\"id\": 1, \"body\": [\"AI_TEST_R38_BODY\"], \"title\": \"AI_TEST_20261230_R38_NOTICE\", \"status\": \"DRAFT\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_BODY\", \"trashed\": false, \"audience\": \"ALL\", \"expiresAt\": null, \"logicalId\": 1, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 1, \"storedStatus\": \"DRAFT\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"effect_status\": \"NONE\", \"approvalCaseId\": null, \"templateVersion\": null, \"approval_case_id\": null, \"application_status\": null, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','1','2026-12-31 23:13:15','2026-12-30 23:13:15'),(5,1,'CMD:engagement.notice.submit','r38-submit-1','dd8b9a108481d8184dc4648b796bbff9aad062ac2fa5fa0d9650d08b84fa8e01','COMPLETED',201,'{\"id\": 1, \"body\": [\"AI_TEST_R38_BODY\"], \"title\": \"AI_TEST_20261230_R38_NOTICE\", \"status\": \"PENDING_APPROVAL\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_BODY\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 1, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 1, \"storedStatus\": \"PENDING_APPROVAL\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 1, \"templateVersion\": null, \"approval_case_id\": 1, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','1','2026-12-31 23:13:31','2026-12-30 23:13:31'),(8,2,'CMD:workflow.case.decide.1','r38-hr-approve','f2433efcfcf78afa6c26cb2b9224e3c59131e6ca1b0420410a8adb58a16d10af','COMPLETED',200,'{\"case_id\": 1, \"effects\": [], \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}','case','1','2026-12-31 23:14:28','2026-12-30 23:14:28'),(9,2,'CMD:engagement.notice.publish','r38-hr-publish','dd8b9a108481d8184dc4648b796bbff9aad062ac2fa5fa0d9650d08b84fa8e01','COMPLETED',200,'{\"id\": 1, \"body\": [\"AI_TEST_R38_BODY\"], \"title\": \"AI_TEST_20261230_R38_NOTICE\", \"status\": \"PUBLISHED\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_BODY\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 1, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": \"2026-12-30T23:15:06Z\", \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 1, \"storedStatus\": \"PUBLISHED\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 1, \"templateVersion\": null, \"approval_case_id\": 1, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','1','2026-12-31 23:15:06','2026-12-30 23:15:06'),(10,1,'POST:v1/engagement/notifications/{notification}/read','notification-read-1','60342b2c240fe25394877de0e26e0f53e14420cb52b66a9b1f49b2c5b53ee859','COMPLETED',200,'{\"code\": \"OK\", \"data\": {\"id\": 1, \"read\": true, \"type\": \"NOTICE_PUBLISHED\", \"valid\": true, \"payload\": {\"notice_id\": 1, \"requires_ack\": false}, \"delivery\": null, \"createdAt\": \"2026-12-30T23:15:06Z\", \"invalidReason\": null}, \"message\": \"OK\", \"request_id\": \"01MB4KRVCXN2Q3HQFAWBYCEBCC\"}',NULL,NULL,'2026-12-31 23:15:10','2026-12-30 23:15:10'),(11,2,'POST:v1/engagement/notifications/{notification}/read','notification-read-2','5819986184e3f1c8ea059f8d5b85a23cccc5aee2e5ca6f155416453384d13fbb','COMPLETED',200,'{\"code\": \"OK\", \"data\": {\"id\": 2, \"read\": true, \"type\": \"NOTICE_PUBLISHED\", \"valid\": true, \"payload\": {\"notice_id\": 1, \"requires_ack\": false}, \"delivery\": null, \"createdAt\": \"2026-12-30T23:15:06Z\", \"invalidReason\": null}, \"message\": \"OK\", \"request_id\": \"01MB4KSRYKSF898E0GMYCKRWV3\"}',NULL,NULL,'2026-12-31 23:15:40','2026-12-30 23:15:40'),(12,1,'CMD:engagement.notice.create','r38-notice2-create','ccd3bdcd968bc7ca338f351546cf52e9c0024620c0010f4d960512d2cf892ff0','COMPLETED',201,'{\"id\": 2, \"body\": [\"AI_TEST_R38_B2\"], \"title\": \"AI_TEST_20261230_R38_NOTICE2\", \"status\": \"DRAFT\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B2\", \"trashed\": false, \"audience\": \"ALL\", \"expiresAt\": null, \"logicalId\": 2, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 2, \"storedStatus\": \"DRAFT\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"effect_status\": \"NONE\", \"approvalCaseId\": null, \"templateVersion\": null, \"approval_case_id\": null, \"application_status\": null, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','2','2026-12-31 23:17:04','2026-12-30 23:17:04'),(13,1,'CMD:engagement.notice.submit','r38-notice2-submit','23c30c0296ff700196b395947759d08cb2f6112aa36c244aa2546ce1c7fa378b','COMPLETED',201,'{\"id\": 2, \"body\": [\"AI_TEST_R38_B2\"], \"title\": \"AI_TEST_20261230_R38_NOTICE2\", \"status\": \"PENDING_APPROVAL\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B2\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 2, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 2, \"storedStatus\": \"PENDING_APPROVAL\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 2, \"templateVersion\": null, \"approval_case_id\": 2, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','2','2026-12-31 23:17:04','2026-12-30 23:17:04'),(14,2,'CMD:workflow.case.decide.2','r38-decide-2','2e9a80decbaa4f5c7af96fe4d83f7f2e1bf95f203406b9de35841803d763ce19','COMPLETED',200,'{\"case_id\": 2, \"effects\": [], \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}','case','2','2026-12-31 23:17:06','2026-12-30 23:17:06'),(15,1,'CMD:engagement.notice.publish','r38-publish-2','23c30c0296ff700196b395947759d08cb2f6112aa36c244aa2546ce1c7fa378b','COMPLETED',200,'{\"id\": 2, \"body\": [\"AI_TEST_R38_B2\"], \"title\": \"AI_TEST_20261230_R38_NOTICE2\", \"status\": \"PUBLISHED\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B2\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 2, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": \"2026-12-30T23:17:06Z\", \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 2, \"storedStatus\": \"PUBLISHED\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 2, \"templateVersion\": null, \"approval_case_id\": 2, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','2','2026-12-31 23:17:06','2026-12-30 23:17:06'),(16,1,'POST:v1/engagement/notifications/{notification}/read','notification-read-8','2cc0a8480dc09b5d6c7265d74144aa5acebea1717fd599aea9b5faba01ffcf5a','COMPLETED',200,'{\"code\": \"OK\", \"data\": {\"id\": 8, \"read\": true, \"type\": \"NOTICE_PUBLISHED\", \"valid\": true, \"payload\": {\"notice_id\": 2, \"requires_ack\": false}, \"delivery\": null, \"createdAt\": \"2026-12-30T23:17:06Z\", \"invalidReason\": null}, \"message\": \"OK\", \"request_id\": \"01MB4KWRCN9NBQDB29C83JD9WE\"}',NULL,NULL,'2026-12-31 23:17:18','2026-12-30 23:17:18'),(17,2,'POST:v1/engagement/notifications/{notification}/read','notification-read-9','4421a3202e9d1624d8f041daacec74d4377f40a3a15bb842b93cf9b104a72d93','COMPLETED',200,'{\"code\": \"OK\", \"data\": {\"id\": 9, \"read\": true, \"type\": \"NOTICE_PUBLISHED\", \"valid\": true, \"payload\": {\"notice_id\": 2, \"requires_ack\": false}, \"delivery\": null, \"createdAt\": \"2026-12-30T23:17:06Z\", \"invalidReason\": null}, \"message\": \"OK\", \"request_id\": \"01MB4KYS3E5XC8V6HN7A7AERVT\"}',NULL,NULL,'2026-12-31 23:18:24','2026-12-30 23:18:24'),(18,3,'POST:v1/engagement/notifications/{notification}/read','notification-read-10','4b4acdf95a1634a0e89137dc2447852bf1dc26185abbf28e8b05f3481ebb67ae','COMPLETED',200,'{\"code\": \"OK\", \"data\": {\"id\": 10, \"read\": true, \"type\": \"NOTICE_PUBLISHED\", \"valid\": true, \"payload\": {\"notice_id\": 2, \"requires_ack\": false}, \"delivery\": null, \"createdAt\": \"2026-12-30T23:17:06Z\", \"invalidReason\": null}, \"message\": \"OK\", \"request_id\": \"01MB4M11SWCKA82T1HTAE02CQZ\"}',NULL,NULL,'2026-12-31 23:19:39','2026-12-30 23:19:39'),(19,3,'POST:v1/engagement/notifications/{notification}/read','notification-read-3','95c38579967bb3c4491370aef3e37cd952f5e9f382df733c8819ff2b27214be9','COMPLETED',200,'{\"code\": \"OK\", \"data\": {\"id\": 3, \"read\": true, \"type\": \"NOTICE_PUBLISHED\", \"valid\": true, \"payload\": {\"notice_id\": 1, \"requires_ack\": false}, \"delivery\": null, \"createdAt\": \"2026-12-30T23:15:06Z\", \"invalidReason\": null}, \"message\": \"OK\", \"request_id\": \"01MB4M11X0X6ABZRZRWEWGBHY3\"}',NULL,NULL,'2026-12-31 23:19:39','2026-12-30 23:19:39'),(20,1,'CMD:engagement.notice.create','r38-n3-create','81506c23d594064e72bd67efeee15626dbe41db0a9e5fc1b2d251528ab5993d3','COMPLETED',201,'{\"id\": 3, \"body\": [\"AI_TEST_R38_B3\"], \"title\": \"AI_TEST_20261230_R38_NOTICE3\", \"status\": \"DRAFT\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B3\", \"trashed\": false, \"audience\": \"ALL\", \"expiresAt\": null, \"logicalId\": 3, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 3, \"storedStatus\": \"DRAFT\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"effect_status\": \"NONE\", \"approvalCaseId\": null, \"templateVersion\": null, \"approval_case_id\": null, \"application_status\": null, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','3','2026-12-31 23:20:05','2026-12-30 23:20:05'),(21,1,'CMD:engagement.notice.submit','r38-n3-submit','eab96e86c376f42b2f9ae6a099da45f199c80d0534e2f21618b0f54f5d03cd58','COMPLETED',201,'{\"id\": 3, \"body\": [\"AI_TEST_R38_B3\"], \"title\": \"AI_TEST_20261230_R38_NOTICE3\", \"status\": \"PENDING_APPROVAL\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B3\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 3, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 3, \"storedStatus\": \"PENDING_APPROVAL\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 3, \"templateVersion\": null, \"approval_case_id\": 3, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','3','2026-12-31 23:20:05','2026-12-30 23:20:05'),(22,2,'CMD:workflow.case.decide.3','r38-decide-n3','42c8b8e204f0a8c4829185e5778914bf770eb5d3af7545fb2021466a2cb5e38f','COMPLETED',200,'{\"case_id\": 3, \"effects\": [], \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}','case','3','2026-12-31 23:20:45','2026-12-30 23:20:45'),(23,1,'CMD:engagement.notice.publish','r38-n3-publish','eab96e86c376f42b2f9ae6a099da45f199c80d0534e2f21618b0f54f5d03cd58','COMPLETED',200,'{\"id\": 3, \"body\": [\"AI_TEST_R38_B3\"], \"title\": \"AI_TEST_20261230_R38_NOTICE3\", \"status\": \"PUBLISHED\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B3\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 3, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": \"2026-12-30T23:20:45Z\", \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 3, \"storedStatus\": \"PUBLISHED\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 3, \"templateVersion\": null, \"approval_case_id\": 3, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','3','2026-12-31 23:20:45','2026-12-30 23:20:45'),(24,1,'POST:v1/engagement/notifications/{notification}/read','notification-read-15','53d7425e9ba7c72d0353c1bebbc04c96ecdbb2c64b6fc9a6163a2008ea153398','COMPLETED',200,'{\"code\": \"OK\", \"data\": {\"id\": 15, \"read\": true, \"type\": \"NOTICE_PUBLISHED\", \"valid\": true, \"payload\": {\"notice_id\": 3, \"requires_ack\": false}, \"delivery\": null, \"createdAt\": \"2026-12-30T23:20:45Z\", \"invalidReason\": null}, \"message\": \"OK\", \"request_id\": \"01MB4M34ZT1G9NNP11X6QTQEA7\"}',NULL,NULL,'2026-12-31 23:20:47','2026-12-30 23:20:47'),(25,1,'CMD:engagement.notice.create','r38-n4-create','02bc33e69c82e16cb930a91f06c077a1b51de787bafbc813733b20c34616c84d','COMPLETED',201,'{\"id\": 4, \"body\": [\"AI_TEST_R38_B4\"], \"title\": \"AI_TEST_20261230_R38_NOTICE4\", \"status\": \"DRAFT\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B4\", \"trashed\": false, \"audience\": \"ALL\", \"expiresAt\": null, \"logicalId\": 4, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 4, \"storedStatus\": \"DRAFT\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"effect_status\": \"NONE\", \"approvalCaseId\": null, \"templateVersion\": null, \"approval_case_id\": null, \"application_status\": null, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','4','2026-12-31 23:21:02','2026-12-30 23:21:02'),(26,1,'CMD:engagement.notice.submit','r38-n4-submit','7074c14a7fed684100247e1d54450ca5d76a14f99971686ea72a2df484690ff8','COMPLETED',201,'{\"id\": 4, \"body\": [\"AI_TEST_R38_B4\"], \"title\": \"AI_TEST_20261230_R38_NOTICE4\", \"status\": \"PENDING_APPROVAL\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B4\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 4, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 4, \"storedStatus\": \"PENDING_APPROVAL\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 4, \"templateVersion\": null, \"approval_case_id\": 4, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','4','2026-12-31 23:21:02','2026-12-30 23:21:02'),(27,2,'CMD:workflow.case.decide.4','r38-decide-n4','88fa2d44a6352325576525b19c5b8eb61d6e4067b207ea87d50b91742f387e32','COMPLETED',200,'{\"case_id\": 4, \"effects\": [], \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}','case','4','2026-12-31 23:21:04','2026-12-30 23:21:04'),(28,1,'CMD:engagement.notice.publish','r38-n4-publish','7074c14a7fed684100247e1d54450ca5d76a14f99971686ea72a2df484690ff8','COMPLETED',200,'{\"id\": 4, \"body\": [\"AI_TEST_R38_B4\"], \"title\": \"AI_TEST_20261230_R38_NOTICE4\", \"status\": \"PUBLISHED\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B4\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 4, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": \"2026-12-30T23:21:04Z\", \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 4, \"storedStatus\": \"PUBLISHED\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 4, \"templateVersion\": null, \"approval_case_id\": 4, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','4','2026-12-31 23:21:04','2026-12-30 23:21:04'),(29,1,'POST:v1/engagement/notifications/{notification}/read','notification-read-22','1f06adad481451da26a0d7739367563afaa22140e2c480a0687a0918c96a8731','COMPLETED',200,'{\"code\": \"OK\", \"data\": {\"id\": 22, \"read\": true, \"type\": \"NOTICE_PUBLISHED\", \"valid\": true, \"payload\": {\"notice_id\": 4, \"requires_ack\": false}, \"delivery\": null, \"createdAt\": \"2026-12-30T23:21:04Z\", \"invalidReason\": null}, \"message\": \"OK\", \"request_id\": \"01MB4M3PX8AJBYKSD1K4CXV0DJ\"}',NULL,NULL,'2026-12-31 23:21:06','2026-12-30 23:21:06'),(30,1,'CMD:engagement.notice.create','r38-n5-create','87a729d9ed2ca381f4d66477d248e848dab56df380fd5aae0ab13cf93145fa3f','COMPLETED',201,'{\"id\": 5, \"body\": [\"AI_TEST_R38_B5\"], \"title\": \"AI_TEST_20261230_R38_NOTICE5\", \"status\": \"DRAFT\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B5\", \"trashed\": false, \"audience\": \"ALL\", \"expiresAt\": null, \"logicalId\": 5, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 5, \"storedStatus\": \"DRAFT\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"effect_status\": \"NONE\", \"approvalCaseId\": null, \"templateVersion\": null, \"approval_case_id\": null, \"application_status\": null, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','5','2026-12-31 23:21:17','2026-12-30 23:21:17'),(31,1,'CMD:engagement.notice.submit','r38-n5-submit','ffa7e0c2246d5c56102c0250862a2171a6165a5f886f747ba8038fe7f726c4a4','COMPLETED',201,'{\"id\": 5, \"body\": [\"AI_TEST_R38_B5\"], \"title\": \"AI_TEST_20261230_R38_NOTICE5\", \"status\": \"PENDING_APPROVAL\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B5\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 5, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 5, \"storedStatus\": \"PENDING_APPROVAL\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 5, \"templateVersion\": null, \"approval_case_id\": 5, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','5','2026-12-31 23:21:17','2026-12-30 23:21:17'),(32,2,'CMD:workflow.case.decide.5','r38-decide-n5','7b41bc6dd6f4d8ff97997db575fae7753e04169948e61bb60348ee159035d643','COMPLETED',200,'{\"case_id\": 5, \"effects\": [], \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}','case','5','2026-12-31 23:21:54','2026-12-30 23:21:54'),(33,1,'CMD:engagement.notice.publish','r38-n5-publish','ffa7e0c2246d5c56102c0250862a2171a6165a5f886f747ba8038fe7f726c4a4','COMPLETED',200,'{\"id\": 5, \"body\": [\"AI_TEST_R38_B5\"], \"title\": \"AI_TEST_20261230_R38_NOTICE5\", \"status\": \"PUBLISHED\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B5\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 5, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": \"2026-12-30T23:21:56Z\", \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 5, \"storedStatus\": \"PUBLISHED\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 5, \"templateVersion\": null, \"approval_case_id\": 5, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','5','2026-12-31 23:21:56','2026-12-30 23:21:56'),(34,1,'POST:v1/engagement/notifications/{notification}/read','notification-read-29','abf0105ce55060b91722235645489428cd71c123e3bfacda728a73e4fcd31518','COMPLETED',200,'{\"code\": \"OK\", \"data\": {\"id\": 29, \"read\": true, \"type\": \"NOTICE_PUBLISHED\", \"valid\": true, \"payload\": {\"notice_id\": 5, \"requires_ack\": false}, \"delivery\": null, \"createdAt\": \"2026-12-30T23:21:56Z\", \"invalidReason\": null}, \"message\": \"OK\", \"request_id\": \"01MB4M59KKXYHGPP29VMFVE7V7\"}',NULL,NULL,'2026-12-31 23:21:58','2026-12-30 23:21:58'),(35,1,'CMD:engagement.notice.create','r38-n6-create','8b7566c2689e6a5c33a3aee0295914a9def1e6024924d78cf4435efc87b2beeb','COMPLETED',201,'{\"id\": 6, \"body\": [\"AI_TEST_R38_B6\"], \"title\": \"AI_TEST_20261230_R38_NOTICE6\", \"status\": \"DRAFT\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B6\", \"trashed\": false, \"audience\": \"ALL\", \"expiresAt\": null, \"logicalId\": 6, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 6, \"storedStatus\": \"DRAFT\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"effect_status\": \"NONE\", \"approvalCaseId\": null, \"templateVersion\": null, \"approval_case_id\": null, \"application_status\": null, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','6','2026-12-31 23:22:08','2026-12-30 23:22:08'),(36,1,'CMD:engagement.notice.submit','r38-n6-submit','1da11115da5974594e68a33d9b98e36cb51d0811ff4c792019b9c218cc5e5ad1','COMPLETED',201,'{\"id\": 6, \"body\": [\"AI_TEST_R38_B6\"], \"title\": \"AI_TEST_20261230_R38_NOTICE6\", \"status\": \"PENDING_APPROVAL\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B6\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 6, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 6, \"storedStatus\": \"PENDING_APPROVAL\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 6, \"templateVersion\": null, \"approval_case_id\": 6, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','6','2026-12-31 23:22:08','2026-12-30 23:22:08'),(37,2,'CMD:workflow.case.decide.6','r38-decide-n6','55f0d6c0f646b0a3898ae138373b62632f573a718d9e10283ee5ab0fa7d1ecc6','COMPLETED',200,'{\"case_id\": 6, \"effects\": [], \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}','case','6','2026-12-31 23:22:10','2026-12-30 23:22:10'),(38,1,'CMD:engagement.notice.publish','r38-n6-publish','1da11115da5974594e68a33d9b98e36cb51d0811ff4c792019b9c218cc5e5ad1','COMPLETED',200,'{\"id\": 6, \"body\": [\"AI_TEST_R38_B6\"], \"title\": \"AI_TEST_20261230_R38_NOTICE6\", \"status\": \"PUBLISHED\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B6\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 6, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": \"2026-12-30T23:22:10Z\", \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 6, \"storedStatus\": \"PUBLISHED\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 6, \"templateVersion\": null, \"approval_case_id\": 6, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','6','2026-12-31 23:22:10','2026-12-30 23:22:10'),(39,1,'POST:v1/engagement/notifications/{notification}/read','notification-read-36','1075da8531c01d8a860688e986067608f5f1ba1a5b10761539e0f8c0751a0db8','COMPLETED',200,'{\"code\": \"OK\", \"data\": {\"id\": 36, \"read\": true, \"type\": \"NOTICE_PUBLISHED\", \"valid\": true, \"payload\": {\"notice_id\": 6, \"requires_ack\": false}, \"delivery\": null, \"createdAt\": \"2026-12-30T23:22:10Z\", \"invalidReason\": null}, \"message\": \"OK\", \"request_id\": \"01MB4M7CH25PDHED9DE7NWYP1Q\"}',NULL,NULL,'2026-12-31 23:23:06','2026-12-30 23:23:06'),(40,1,'CMD:engagement.notice.create','r38-n7-create','5e381c94c929c917de95e3333b89709c622854f6ecaace1f67709e7badc94a62','COMPLETED',201,'{\"id\": 7, \"body\": [\"AI_TEST_R38_B7\"], \"title\": \"AI_TEST_20261230_R38_NOTICE7\", \"status\": \"DRAFT\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B7\", \"trashed\": false, \"audience\": \"ALL\", \"expiresAt\": null, \"logicalId\": 7, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 7, \"storedStatus\": \"DRAFT\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"effect_status\": \"NONE\", \"approvalCaseId\": null, \"templateVersion\": null, \"approval_case_id\": null, \"application_status\": null, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','7','2026-12-31 23:23:19','2026-12-30 23:23:19'),(41,1,'CMD:engagement.notice.submit','r38-n7-submit','fd9eb3705224fa45754b2f99e3e6b78006648765d9e9d4998ac8f4abc75fd6ee','COMPLETED',201,'{\"id\": 7, \"body\": [\"AI_TEST_R38_B7\"], \"title\": \"AI_TEST_20261230_R38_NOTICE7\", \"status\": \"PENDING_APPROVAL\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B7\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 7, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 7, \"storedStatus\": \"PENDING_APPROVAL\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 7, \"templateVersion\": null, \"approval_case_id\": 7, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','7','2026-12-31 23:23:19','2026-12-30 23:23:19'),(42,2,'CMD:workflow.case.decide.7','r38-decide-n7','1fad1bb23a7f8cc7a57eb0cf23727d51c348bedaefe8f28dc70311b634a7363c','COMPLETED',200,'{\"case_id\": 7, \"effects\": [], \"effect_status\": \"NONE\", \"application_status\": \"APPROVED\"}','case','7','2026-12-31 23:23:21','2026-12-30 23:23:21'),(43,1,'CMD:engagement.notice.publish','r38-n7-publish','fd9eb3705224fa45754b2f99e3e6b78006648765d9e9d4998ac8f4abc75fd6ee','COMPLETED',200,'{\"id\": 7, \"body\": [\"AI_TEST_R38_B7\"], \"title\": \"AI_TEST_20261230_R38_NOTICE7\", \"status\": \"PUBLISHED\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"AI_TEST_R38_B7\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 7, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": \"2026-12-30T23:23:21Z\", \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 7, \"storedStatus\": \"PUBLISHED\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 7, \"templateVersion\": null, \"approval_case_id\": 7, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','7','2026-12-31 23:23:21','2026-12-30 23:23:21'),(44,1,'POST:v1/engagement/notifications/{notification}/read','notification-read-43','322bb4a97bf6047226e5699cab095902eff4486d2a3b74107923c814a252b91c','COMPLETED',200,'{\"code\": \"OK\", \"data\": {\"id\": 43, \"read\": true, \"type\": \"NOTICE_PUBLISHED\", \"valid\": true, \"payload\": {\"notice_id\": 7, \"requires_ack\": false}, \"delivery\": null, \"createdAt\": \"2026-12-30T23:23:21Z\", \"invalidReason\": null}, \"message\": \"OK\", \"request_id\": \"01MB4M7X3BV2MVXFN9ZSRJDB8C\"}',NULL,NULL,'2026-12-31 23:23:23','2026-12-30 23:23:23'),(45,1,'CMD:engagement.notice.create','r38-valid-draft','6d66a2a5c4737ee41409848edc11c1b950dd499fb7087f7f0b7d1f1cecebf2b9','COMPLETED',201,'{\"id\": 8, \"body\": [\"b\"], \"title\": \"AI_TEST_20261230_R38_VALIDATION\", \"status\": \"DRAFT\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"b\", \"trashed\": false, \"audience\": \"ALL\", \"expiresAt\": null, \"logicalId\": 8, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 8, \"storedStatus\": \"DRAFT\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"effect_status\": \"NONE\", \"approvalCaseId\": null, \"templateVersion\": null, \"approval_case_id\": null, \"application_status\": null, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','8','2026-12-31 23:29:29','2026-12-30 23:29:29'),(49,1,'CMD:engagement.notice.create','r38-n8-create','5a6fc5bfdae9857660bd257510baa89a1d6d4ad2d68caab30aa6f433b8038717','COMPLETED',201,'{\"id\": 9, \"body\": [\"b\"], \"title\": \"AI_TEST_20261230_R38_DRAFT8\", \"status\": \"DRAFT\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"b\", \"trashed\": false, \"audience\": \"ALL\", \"expiresAt\": null, \"logicalId\": 9, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 9, \"storedStatus\": \"DRAFT\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"effect_status\": \"NONE\", \"approvalCaseId\": null, \"templateVersion\": null, \"approval_case_id\": null, \"application_status\": null, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','9','2026-12-31 23:29:40','2026-12-30 23:29:40'),(50,1,'CMD:engagement.notice.submit','r38-n8-submit','9ea53e7dafdf1036dbfcec460d40b4384226516214d6acacf28e668844414ceb','COMPLETED',201,'{\"id\": 9, \"body\": [\"b\"], \"title\": \"AI_TEST_20261230_R38_DRAFT8\", \"status\": \"PENDING_APPROVAL\", \"allowed\": {\"history\": true, \"acknowledge\": false}, \"summary\": \"b\", \"trashed\": false, \"audience\": \"ALL\", \"logicalId\": 9, \"roleCodes\": [], \"approvedAt\": null, \"archivedAt\": null, \"authorName\": \"demo.admin\", \"is_current\": true, \"orgUnitIds\": [], \"publishedAt\": null, \"requiresAck\": false, \"retractedAt\": null, \"revision_no\": 1, \"scheduledAt\": null, \"acknowledged\": false, \"aggregate_id\": 9, \"storedStatus\": \"PENDING_APPROVAL\", \"templateCode\": null, \"audienceCount\": 7, \"audienceLabel\": \"All employees\", \"approvalCaseId\": 8, \"templateVersion\": null, \"approval_case_id\": 8, \"acknowledgementCount\": 0, \"previous_revision_id\": null}','notice','9','2026-12-31 23:29:40','2026-12-30 23:29:40'),(52,1,'POST:v1/engagement/notifications/{notification}/read','r38-key-1','60342b2c240fe25394877de0e26e0f53e14420cb52b66a9b1f49b2c5b53ee859','COMPLETED',200,'{\"code\": \"OK\", \"data\": {\"id\": 1, \"read\": true, \"type\": \"NOTICE_PUBLISHED\", \"valid\": true, \"payload\": {\"notice_id\": 1, \"requires_ack\": false}, \"delivery\": null, \"createdAt\": \"2026-12-30T23:15:06Z\", \"invalidReason\": null}, \"message\": \"OK\", \"request_id\": \"01MB4MKDYVF6VGY42EJFGG034P\"}',NULL,NULL,'2026-12-31 23:29:41','2026-12-30 23:29:41'),(53,1,'CMD:reporting.subscription.create','r38-sub-create','9944208f0bc402c34ceaa243be73da12bdab9eb3c6b39bbe357a7f4b4ce1b989','COMPLETED',201,'{\"id\": 1, \"active\": true, \"filters\": [], \"createdAt\": \"2026-12-30T23:29:56Z\", \"frequency\": \"DAILY\", \"lastRunAt\": null, \"nextRunAt\": \"2026-12-31T23:29:56Z\", \"definitionCode\": \"WORKFORCE_HEADCOUNT\", \"recipientUserId\": 1}','report_subscription','1','2026-12-31 23:29:56','2026-12-30 23:29:56'),(54,1,'CMD:reporting.subscription.delete','r38-sub-del','0f3b5025f7f16daff39717dd15c38b5851db0d67bce5c93708292a7166f7dd39','COMPLETED',200,'{\"id\": 1, \"deleted\": true}','report_subscription','1','2026-12-31 23:29:56','2026-12-30 23:29:56'),(55,1,'CMD:notification.template.create','r38-ui-tmpl-1','8729cc9ae0d17d700351c93404fbe6b1504d0e815ae388123500e9e7d0f93eb2','COMPLETED',201,'{\"id\": 1, \"body\": \"AI_TEST_R38_BODY\", \"code\": \"AI_TEST_R38_TMPL\", \"active\": true, \"channel\": \"IN_APP\", \"subject\": \"AI_TEST_R38_SUBJ\", \"version\": 1}','notification_template','1','2026-12-31 23:32:48','2026-12-30 23:32:48'),(56,1,'CMD:notification.template.create','notification-550b1856-4827-483c-9734-b37f1e076d79','93fb6d2131a5d1b463dc5deab1780b678ccb312b029b7f3a1e809757aca2d930','COMPLETED',201,'{\"id\": 2, \"body\": \"AI_TEST_R38_UI_BODY\", \"code\": \"AI_TEST_R38_UI\", \"active\": true, \"channel\": \"IN_APP\", \"subject\": \"AI_TEST_R38_UI_SUBJ\", \"version\": 1}','notification_template','2','2026-12-31 23:33:00','2026-12-30 23:33:00'),(57,1,'CMD:notification.template.create','r38-deny-tmpl-demo.admin','4759704965b447dc6cef62f2380485bd9a874f9bd513e71d8326f40739b3740f','COMPLETED',201,'{\"id\": 3, \"body\": \"b\", \"code\": \"AI_TEST_R38_DENY\", \"active\": true, \"channel\": \"IN_APP\", \"subject\": \"s\", \"version\": 1}','notification_template','3','2026-12-31 23:33:34','2026-12-30 23:33:34'),(59,1,'CMD:notification.delivery.retry','notification-88aa973f-183f-44d1-942b-4dfa27e1a665','e78d7d33e105e3f97ded1d379509359dab799859b4a112104bd7f86cc89222ac','COMPLETED',200,'{\"id\": 49, \"status\": \"FAILED\", \"channel\": \"UNCONFIGURED\", \"sent_at\": null, \"attempts\": 2, \"last_error\": \"NO_PROVIDER_CONFIGURED\", \"delivery_id\": 49, \"template_code\": \"IN_APP_UNCONFIGURED\", \"recipient_user_id\": 7, \"provider_message_id\": null}','notification_delivery','49','2027-01-01 00:47:29','2026-12-31 00:47:29');
/*!40000 ALTER TABLE `idempotency_keys` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `import_jobs`
--

DROP TABLE IF EXISTS `import_jobs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `import_jobs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mode` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'create',
  `schema_version` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `format` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'UPLOADED',
  `original_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `file_object_id` bigint unsigned DEFAULT NULL,
  `file_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `file_size` bigint unsigned NOT NULL,
  `total_rows` int unsigned NOT NULL DEFAULT '0',
  `valid_rows` int unsigned NOT NULL DEFAULT '0',
  `invalid_rows` int unsigned NOT NULL DEFAULT '0',
  `committed_rows` int unsigned NOT NULL DEFAULT '0',
  `failed_rows` int unsigned NOT NULL DEFAULT '0',
  `preview_hash` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `preview_json` json DEFAULT NULL,
  `uploaded_by` bigint unsigned NOT NULL,
  `validated_by` bigint unsigned DEFAULT NULL,
  `committed_by` bigint unsigned DEFAULT NULL,
  `validated_at` datetime(6) DEFAULT NULL,
  `committed_at` datetime(6) DEFAULT NULL,
  `expires_at` datetime(6) DEFAULT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `import_jobs_type_status_idx` (`type`,`status`,`id`),
  KEY `import_jobs_type_index` (`type`),
  KEY `import_jobs_status_index` (`status`),
  KEY `import_jobs_file_object_id_index` (`file_object_id`),
  KEY `import_jobs_mode_status_idx` (`mode`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `import_jobs`
--

LOCK TABLES `import_jobs` WRITE;
/*!40000 ALTER TABLE `import_jobs` DISABLE KEYS */;
/*!40000 ALTER TABLE `import_jobs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `import_rows`
--

DROP TABLE IF EXISTS `import_rows`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `import_rows` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `job_id` bigint unsigned NOT NULL,
  `source_row` int unsigned NOT NULL,
  `external_key` varchar(191) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `raw_json` json NOT NULL,
  `normalized_json` json DEFAULT NULL,
  `preview_json` json DEFAULT NULL,
  `validation_status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `action` varchar(24) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `error_code` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `error_field` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `error_message` text COLLATE utf8mb4_unicode_ci,
  `entity_type` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `entity_id` bigint unsigned DEFAULT NULL,
  `result_status` varchar(24) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `retryable` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `import_rows_job_source_unique` (`job_id`,`source_row`),
  KEY `import_rows_job_validation_idx` (`job_id`,`validation_status`),
  KEY `import_rows_job_id_index` (`job_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `import_rows`
--

LOCK TABLES `import_rows` WRITE;
/*!40000 ALTER TABLE `import_rows` DISABLE KEYS */;
/*!40000 ALTER TABLE `import_rows` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `interviews`
--

DROP TABLE IF EXISTS `interviews`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `interviews` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `candidate_id` bigint unsigned NOT NULL,
  `requisition_id` bigint unsigned NOT NULL,
  `scheduled_at` datetime(6) NOT NULL,
  `duration_minutes` smallint unsigned NOT NULL DEFAULT '60',
  `interviewer` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mode` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'VIDEO',
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SCHEDULED',
  `recommendation` varchar(24) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `feedback` text COLLATE utf8mb4_unicode_ci,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `interviews_candidate_id_index` (`candidate_id`),
  KEY `interviews_requisition_id_index` (`requisition_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `interviews`
--

LOCK TABLES `interviews` WRITE;
/*!40000 ALTER TABLE `interviews` DISABLE KEYS */;
/*!40000 ALTER TABLE `interviews` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `job_batches`
--

DROP TABLE IF EXISTS `job_batches`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `job_batches` (
  `id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `total_jobs` int NOT NULL,
  `pending_jobs` int NOT NULL,
  `failed_jobs` int NOT NULL,
  `failed_job_ids` longtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `options` mediumtext COLLATE utf8mb4_unicode_ci,
  `cancelled_at` int DEFAULT NULL,
  `created_at` int NOT NULL,
  `finished_at` int DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `job_batches`
--

LOCK TABLES `job_batches` WRITE;
/*!40000 ALTER TABLE `job_batches` DISABLE KEYS */;
/*!40000 ALTER TABLE `job_batches` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `jobs`
--

DROP TABLE IF EXISTS `jobs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `jobs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `queue` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `payload` longtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `attempts` smallint unsigned NOT NULL,
  `reserved_at` int unsigned DEFAULT NULL,
  `available_at` int unsigned NOT NULL,
  `created_at` int unsigned NOT NULL,
  PRIMARY KEY (`id`),
  KEY `jobs_queue_index` (`queue`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `jobs`
--

LOCK TABLES `jobs` WRITE;
/*!40000 ALTER TABLE `jobs` DISABLE KEYS */;
/*!40000 ALTER TABLE `jobs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `leave_accounts`
--

DROP TABLE IF EXISTS `leave_accounts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `leave_accounts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `leave_type_id` bigint unsigned NOT NULL,
  `opened_on` date NOT NULL,
  `closed_on` date DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `leave_accounts_employment_id_leave_type_id_opened_on_unique` (`employment_id`,`leave_type_id`,`opened_on`)
) ENGINE=InnoDB AUTO_INCREMENT=19 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `leave_accounts`
--

LOCK TABLES `leave_accounts` WRITE;
/*!40000 ALTER TABLE `leave_accounts` DISABLE KEYS */;
INSERT INTO `leave_accounts` VALUES (1,1,1,'2026-01-01',NULL,'2026-12-30 22:55:18','2026-12-30 22:55:18'),(2,2,1,'2026-01-01',NULL,'2026-12-30 22:55:18','2026-12-30 22:55:18'),(3,3,1,'2026-01-01',NULL,'2026-12-30 22:55:18','2026-12-30 22:55:18'),(4,6,1,'2026-01-01',NULL,'2026-12-30 22:55:18','2026-12-30 22:55:18'),(5,4,1,'2026-01-01',NULL,'2026-12-30 22:55:18','2026-12-30 22:55:18'),(6,5,1,'2026-01-01',NULL,'2026-12-30 22:55:18','2026-12-30 22:55:18'),(7,1001,1,'2026-01-01',NULL,'2026-12-30 22:55:23','2026-12-30 22:55:23'),(8,1002,1,'2026-01-01',NULL,'2026-12-30 22:55:23','2026-12-30 22:55:23'),(9,1003,1,'2026-01-01',NULL,'2026-12-30 22:55:23','2026-12-30 22:55:23'),(10,1004,1,'2026-01-01',NULL,'2026-12-30 22:55:23','2026-12-30 22:55:23'),(11,1005,1,'2026-01-01',NULL,'2026-12-30 22:55:23','2026-12-30 22:55:23'),(12,1006,1,'2026-01-01',NULL,'2026-12-30 22:55:23','2026-12-30 22:55:23'),(13,1007,1,'2026-01-01',NULL,'2026-12-30 22:55:23','2026-12-30 22:55:23'),(14,1008,1,'2026-01-01',NULL,'2026-12-30 22:55:23','2026-12-30 22:55:23'),(15,1009,1,'2026-01-01',NULL,'2026-12-30 22:55:23','2026-12-30 22:55:23'),(16,1010,1,'2026-01-01',NULL,'2026-12-30 22:55:23','2026-12-30 22:55:23'),(17,1011,1,'2026-01-01',NULL,'2026-12-30 22:55:23','2026-12-30 22:55:23'),(18,1012,1,'2027-03-01',NULL,'2026-12-30 22:55:23','2026-12-30 22:55:23');
/*!40000 ALTER TABLE `leave_accounts` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `leave_balances`
--

DROP TABLE IF EXISTS `leave_balances`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `leave_balances` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `leave_type_id` bigint unsigned NOT NULL,
  `as_of` date NOT NULL,
  `granted` int NOT NULL DEFAULT '0',
  `reserved` int NOT NULL DEFAULT '0',
  `consumed` int NOT NULL DEFAULT '0',
  `released` int NOT NULL DEFAULT '0',
  `expired` int NOT NULL DEFAULT '0',
  `adjusted` int NOT NULL DEFAULT '0',
  `reversed` int NOT NULL DEFAULT '0',
  `balance` int NOT NULL DEFAULT '0',
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `leave_balances_employment_id_leave_type_id_unique` (`employment_id`,`leave_type_id`)
) ENGINE=InnoDB AUTO_INCREMENT=7 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `leave_balances`
--

LOCK TABLES `leave_balances` WRITE;
/*!40000 ALTER TABLE `leave_balances` DISABLE KEYS */;
INSERT INTO `leave_balances` VALUES (1,1,1,'2026-01-01',7200,0,0,0,0,0,0,7200,'2026-12-30 22:55:18.000000'),(2,2,1,'2026-01-01',7200,0,0,0,0,0,0,7200,'2026-12-30 22:55:18.000000'),(3,3,1,'2026-01-01',7200,0,0,0,0,0,0,7200,'2026-12-30 22:55:18.000000'),(4,6,1,'2026-01-01',7200,0,0,0,0,0,0,7200,'2026-12-30 22:55:18.000000'),(5,4,1,'2026-01-01',7200,0,0,0,0,0,0,7200,'2026-12-30 22:55:18.000000'),(6,5,1,'2026-01-01',7200,0,0,0,0,0,0,7200,'2026-12-30 22:55:18.000000');
/*!40000 ALTER TABLE `leave_balances` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `leave_ledger_entries`
--

DROP TABLE IF EXISTS `leave_ledger_entries`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `leave_ledger_entries` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `leave_type_id` bigint unsigned NOT NULL,
  `account` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `quantity_minutes` int NOT NULL,
  `business_date` date NOT NULL,
  `effective_on` date NOT NULL,
  `source_type` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_id` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `case_id` bigint unsigned DEFAULT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `entry_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `recorded_at` timestamp(6) NOT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_2f3de277683b3a68f27ac8d66a88a306` (`employment_id`,`leave_type_id`,`source_type`,`source_id`,`account`),
  KEY `leave_ledger_entries_case_id_index` (`case_id`)
) ENGINE=InnoDB AUTO_INCREMENT=19 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `leave_ledger_entries`
--

LOCK TABLES `leave_ledger_entries` WRITE;
/*!40000 ALTER TABLE `leave_ledger_entries` DISABLE KEYS */;
INSERT INTO `leave_ledger_entries` VALUES (1,1,1,'GRANT',7200,'2026-01-01','2026-01-01','DEMO_OPENING','DEMO:ANNUAL:DEMO-0001:2026-01-01',NULL,'合成演示期初年假余额（非真实人事数据）','d6aec026ee4e5de1500aa6fc5b08690bf4c48c2b1178b958ecb4bd31bf4f56a1','2026-12-30 22:55:18.000000','2026-12-30 22:55:18.000000'),(2,2,1,'GRANT',7200,'2026-01-01','2026-01-01','DEMO_OPENING','DEMO:ANNUAL:DEMO-0002:2026-01-01',NULL,'合成演示期初年假余额（非真实人事数据）','ba1d78784b4b670ed4e11ea04147c1db0509427efd6f7283e056007cefcc3387','2026-12-30 22:55:18.000000','2026-12-30 22:55:18.000000'),(3,3,1,'GRANT',7200,'2026-01-01','2026-01-01','DEMO_OPENING','DEMO:ANNUAL:DEMO-0003:2026-01-01',NULL,'合成演示期初年假余额（非真实人事数据）','ea14498c9377cdd8dedd88404ce68067e4fe1468eb23c6af6d71c2c953cf504b','2026-12-30 22:55:18.000000','2026-12-30 22:55:18.000000'),(4,6,1,'GRANT',7200,'2026-01-01','2026-01-01','DEMO_OPENING','DEMO:ANNUAL:DEMO-0004:2026-01-01',NULL,'合成演示期初年假余额（非真实人事数据）','d988979c74cc0dd0dab8c65819364c91457be6ad4bfc303149868ae26ff11bae','2026-12-30 22:55:18.000000','2026-12-30 22:55:18.000000'),(5,4,1,'GRANT',7200,'2026-01-01','2026-01-01','DEMO_OPENING','DEMO:ANNUAL:DEMO-0005:2026-01-01',NULL,'合成演示期初年假余额（非真实人事数据）','836ad00aaa8e9a340c1cfd7a7ae8554557617aace682ccfe5dc2f6a7012a9fac','2026-12-30 22:55:18.000000','2026-12-30 22:55:18.000000'),(6,5,1,'GRANT',7200,'2026-01-01','2026-01-01','DEMO_OPENING','DEMO:ANNUAL:DEMO-0006:2026-01-01',NULL,'合成演示期初年假余额（非真实人事数据）','2517d7e3d3be3eee5fbe986be26120c16f825b7fd0664bedaa1eb7256ba758e2','2026-12-30 22:55:18.000000','2026-12-30 22:55:18.000000'),(7,1001,1,'GRANT',4800,'2026-01-01','2026-01-01','MIGRATION_OPENING','1',NULL,'Opening balance imported from legacy system','6a4ad1a62cb7dc10c501d5f8a67026c0a29b4b801f14d930ec27a9f834dc5a33','2026-12-30 22:55:23.000000','2026-12-30 22:55:23.000000'),(8,1002,1,'GRANT',4800,'2026-01-01','2026-01-01','MIGRATION_OPENING','2',NULL,'Opening balance imported from legacy system','8ebb412f5777c49e765b4d229f994edbdeb4422c299cfa85f050cb15cff85b80','2026-12-30 22:55:23.000000','2026-12-30 22:55:23.000000'),(9,1003,1,'GRANT',4800,'2026-01-01','2026-01-01','MIGRATION_OPENING','3',NULL,'Opening balance imported from legacy system','adcab85073a4d73b9c0647b7d14eb4853d66fd844027cbc2528ba72f08d1b2ff','2026-12-30 22:55:23.000000','2026-12-30 22:55:23.000000'),(10,1004,1,'GRANT',4800,'2026-01-01','2026-01-01','MIGRATION_OPENING','4',NULL,'Opening balance imported from legacy system','ef79e3bc9db5fb1fbf058c76483948ad12da882e8cfe6537cfdbf95e227d69ee','2026-12-30 22:55:23.000000','2026-12-30 22:55:23.000000'),(11,1005,1,'GRANT',4800,'2026-01-01','2026-01-01','MIGRATION_OPENING','5',NULL,'Opening balance imported from legacy system','2dcecb66bbe450d92fc5523d1cfb71bb6e7afc0b372f618b0cbdd85397c15383','2026-12-30 22:55:23.000000','2026-12-30 22:55:23.000000'),(12,1006,1,'GRANT',4800,'2026-01-01','2026-01-01','MIGRATION_OPENING','6',NULL,'Opening balance imported from legacy system','cd5a2b139a4f41674a745e6e1145d5862340f7e00bc4064b074cea86ba78639e','2026-12-30 22:55:23.000000','2026-12-30 22:55:23.000000'),(13,1007,1,'GRANT',4800,'2026-01-01','2026-01-01','MIGRATION_OPENING','7',NULL,'Opening balance imported from legacy system','45827f8e903adfa097f37fe7d404d0744a9b3438f4b8e6bb7866d2223f2174b7','2026-12-30 22:55:23.000000','2026-12-30 22:55:23.000000'),(14,1008,1,'GRANT',4800,'2026-01-01','2026-01-01','MIGRATION_OPENING','8',NULL,'Opening balance imported from legacy system','6909d2d5b7f65deaf99661f763316a3a63fa7b5ead760c3fec34586bb7c1560c','2026-12-30 22:55:23.000000','2026-12-30 22:55:23.000000'),(15,1009,1,'GRANT',4800,'2026-01-01','2026-01-01','MIGRATION_OPENING','9',NULL,'Opening balance imported from legacy system','7a0e4f608a6d8cd6e2cbc741dd0076c7bf562dcfa55727f1d22c8f6e577d5559','2026-12-30 22:55:23.000000','2026-12-30 22:55:23.000000'),(16,1010,1,'GRANT',4800,'2026-01-01','2026-01-01','MIGRATION_OPENING','10',NULL,'Opening balance imported from legacy system','91d68e65c39ef33d9908651315780e62e4f54e21ec53561ec37d97f4be1887e0','2026-12-30 22:55:23.000000','2026-12-30 22:55:23.000000'),(17,1011,1,'GRANT',4800,'2026-01-01','2026-01-01','MIGRATION_OPENING','11',NULL,'Opening balance imported from legacy system','f5cdcb371fd78133f15674521359ca93b5452fc32f3d9445d8eeb444a7c9bb5c','2026-12-30 22:55:23.000000','2026-12-30 22:55:23.000000'),(18,1012,1,'GRANT',4800,'2027-03-01','2027-03-01','MIGRATION_OPENING','12',NULL,'Opening balance imported from legacy system','00d6b209c9e9edca7debf6f4d0f300a588e8e05fead77367df36b210905eff6e','2026-12-30 22:55:23.000000','2026-12-30 22:55:23.000000');
/*!40000 ALTER TABLE `leave_ledger_entries` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `leave_policy_versions`
--

DROP TABLE IF EXISTS `leave_policy_versions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `leave_policy_versions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `leave_type_id` bigint unsigned NOT NULL,
  `version` int unsigned NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PUBLISHED',
  `effective_from` date NOT NULL,
  `effective_to` date NOT NULL,
  `applies_to_json` json NOT NULL,
  `accrual_json` json NOT NULL,
  `payroll_treatment` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `paid_ratio_scaled` int unsigned DEFAULT NULL,
  `carryover_json` json DEFAULT NULL,
  `min_notice_days` smallint unsigned NOT NULL DEFAULT '0',
  `max_consecutive_days` smallint unsigned DEFAULT NULL,
  `requires_attachment_over_days` smallint unsigned DEFAULT NULL,
  `allow_half_day` tinyint(1) NOT NULL DEFAULT '1',
  `legal_basis` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `published_at` datetime(6) NOT NULL,
  `published_by` bigint unsigned NOT NULL,
  `retired_at` datetime(6) DEFAULT NULL,
  `retire_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `leave_policy_type_version_unique` (`leave_type_id`,`version`),
  KEY `leave_policy_effective_idx` (`leave_type_id`,`effective_from`),
  KEY `leave_policy_state_idx` (`leave_type_id`,`status`,`effective_to`),
  KEY `leave_policy_versions_leave_type_id_index` (`leave_type_id`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `leave_policy_versions`
--

LOCK TABLES `leave_policy_versions` WRITE;
/*!40000 ALTER TABLE `leave_policy_versions` DISABLE KEYS */;
INSERT INTO `leave_policy_versions` VALUES (1,1,1,'PUBLISHED','2026-01-01','9999-12-31','{\"scope\": \"COMPANY\"}','{\"mode\": \"ANNUAL_FIXED\", \"minutes_per_year\": 7200}','PAID',NULL,NULL,0,NULL,NULL,1,'内部人事管理制度（合成演示）','2026-12-30 22:54:50.000000',1,NULL,NULL,'2026-12-30 22:54:50.000000'),(2,2,1,'PUBLISHED','2026-01-01','9999-12-31','{\"scope\": \"COMPANY\"}','{\"mode\": \"ANNUAL_FIXED\", \"minutes_per_year\": 0}','PAID',NULL,NULL,0,NULL,1,1,'内部人事管理制度（合成演示）','2026-12-30 22:54:50.000000',1,NULL,NULL,'2026-12-30 22:54:50.000000'),(3,3,1,'PUBLISHED','2026-01-01','9999-12-31','{\"scope\": \"COMPANY\"}','{\"mode\": \"ANNUAL_FIXED\", \"minutes_per_year\": 0}','PAID',NULL,NULL,0,NULL,NULL,1,NULL,'2026-12-30 22:54:50.000000',1,NULL,NULL,'2026-12-30 22:54:50.000000');
/*!40000 ALTER TABLE `leave_policy_versions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `leave_request_projections`
--

DROP TABLE IF EXISTS `leave_request_projections`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `leave_request_projections` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `actor_user_id` bigint unsigned DEFAULT NULL,
  `org_unit_id` bigint unsigned DEFAULT NULL,
  `leave_type_id` bigint unsigned NOT NULL,
  `leave_policy_version_id` bigint unsigned DEFAULT NULL,
  `case_id` bigint unsigned NOT NULL,
  `from_date` date NOT NULL,
  `to_date` date NOT NULL,
  `minutes` int NOT NULL,
  `state` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `leave_request_projections_case_id_unique` (`case_id`),
  KEY `leave_request_projections_actor_user_id_index` (`actor_user_id`),
  KEY `leave_request_projections_leave_policy_version_id_index` (`leave_policy_version_id`),
  KEY `leave_request_projections_org_unit_id_index` (`org_unit_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `leave_request_projections`
--

LOCK TABLES `leave_request_projections` WRITE;
/*!40000 ALTER TABLE `leave_request_projections` DISABLE KEYS */;
/*!40000 ALTER TABLE `leave_request_projections` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `leave_types`
--

DROP TABLE IF EXISTS `leave_types`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `leave_types` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `is_statutory` tinyint(1) NOT NULL DEFAULT '0',
  `is_annual` tinyint(1) NOT NULL DEFAULT '0',
  `unit` varchar(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `annual_entitlement_days` decimal(6,2) DEFAULT NULL,
  `requires_attachment` tinyint(1) NOT NULL DEFAULT '0',
  `allow_negative` tinyint(1) NOT NULL DEFAULT '0',
  `expiry_rule_json` json DEFAULT NULL,
  `legal_basis` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `leave_types_code_unique` (`code`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `leave_types`
--

LOCK TABLES `leave_types` WRITE;
/*!40000 ALTER TABLE `leave_types` DISABLE KEYS */;
INSERT INTO `leave_types` VALUES (1,'ANNUAL','年假',1,1,'DAY',15.00,0,0,NULL,'内部人事管理制度（合成演示）',1,'ACTIVE','2026-12-30 22:54:50','2026-12-30 22:54:50'),(2,'SICK','病假',1,0,'DAY',NULL,1,0,NULL,'内部人事管理制度（合成演示）',1,'ACTIVE','2026-12-30 22:54:50','2026-12-30 22:54:50'),(3,'PERSONAL','事假',0,0,'DAY',NULL,0,1,NULL,NULL,1,'ACTIVE','2026-12-30 22:54:50','2026-12-30 22:54:50');
/*!40000 ALTER TABLE `leave_types` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `legal_entity_calendars`
--

DROP TABLE IF EXISTS `legal_entity_calendars`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `legal_entity_calendars` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `timezone` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `workweek_json` json NOT NULL,
  `standard_day_minutes` smallint unsigned NOT NULL DEFAULT '480',
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `legal_entity_calendars`
--

LOCK TABLES `legal_entity_calendars` WRITE;
/*!40000 ALTER TABLE `legal_entity_calendars` DISABLE KEYS */;
INSERT INTO `legal_entity_calendars` VALUES (1,'Asia/Shanghai','[1, 2, 3, 4, 5]',480,1,'2026-12-30 22:54:50','2026-12-30 22:54:50');
/*!40000 ALTER TABLE `legal_entity_calendars` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `legal_holds`
--

DROP TABLE IF EXISTS `legal_holds`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `legal_holds` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `retention_class` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `subject_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `subject_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `case_reference` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `starts_at` timestamp NOT NULL,
  `ends_at` timestamp NULL DEFAULT NULL,
  `released_at` timestamp NULL DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `legal_holds`
--

LOCK TABLES `legal_holds` WRITE;
/*!40000 ALTER TABLE `legal_holds` DISABLE KEYS */;
/*!40000 ALTER TABLE `legal_holds` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `lifecycle_intents`
--

DROP TABLE IF EXISTS `lifecycle_intents`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `lifecycle_intents` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `case_id` bigint unsigned NOT NULL,
  `case_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `subject_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `subject_id` bigint unsigned DEFAULT NULL,
  `intent_json` json NOT NULL,
  `employment_id` bigint unsigned DEFAULT NULL,
  `result_employment_id` bigint unsigned DEFAULT NULL,
  `effective_at` datetime(6) DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `offer_id` bigint unsigned DEFAULT NULL,
  `planned_effective_on` date DEFAULT NULL,
  `deduplication_key` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `before_json` json DEFAULT NULL,
  `after_json` json DEFAULT NULL,
  `effect_result_json` json DEFAULT NULL,
  `detail_frozen_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `lifecycle_intents_case_id_unique` (`case_id`),
  UNIQUE KEY `lifecycle_intent_offer_unique` (`case_type`,`offer_id`),
  KEY `lifecycle_intents_employment_id_index` (`employment_id`),
  KEY `lifecycle_intents_result_employment_id_index` (`result_employment_id`),
  KEY `lifecycle_intents_offer_id_index` (`offer_id`),
  KEY `lifecycle_intents_planned_effective_on_index` (`planned_effective_on`),
  KEY `lifecycle_intents_deduplication_key_index` (`deduplication_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `lifecycle_intents`
--

LOCK TABLES `lifecycle_intents` WRITE;
/*!40000 ALTER TABLE `lifecycle_intents` DISABLE KEYS */;
/*!40000 ALTER TABLE `lifecycle_intents` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `lifecycle_tasks`
--

DROP TABLE IF EXISTS `lifecycle_tasks`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `lifecycle_tasks` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `case_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned DEFAULT NULL,
  `task_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `required` tinyint(1) NOT NULL DEFAULT '1',
  `assignee_role` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `waiver_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `due_date` date DEFAULT NULL,
  `completed_at` datetime(6) DEFAULT NULL,
  `completed_by_user_id` bigint unsigned DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CASE',
  `source_id` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `lifecycle_task_case_code_unique` (`case_id`,`task_code`),
  KEY `lifecycle_tasks_case_id_index` (`case_id`),
  KEY `lifecycle_tasks_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `lifecycle_tasks`
--

LOCK TABLES `lifecycle_tasks` WRITE;
/*!40000 ALTER TABLE `lifecycle_tasks` DISABLE KEYS */;
/*!40000 ALTER TABLE `lifecycle_tasks` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `login_attempts`
--

DROP TABLE IF EXISTS `login_attempts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `login_attempts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `username` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `ip` varchar(45) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `succeeded` tinyint(1) NOT NULL DEFAULT '0',
  `attempted_at` timestamp NOT NULL,
  PRIMARY KEY (`id`),
  KEY `login_attempt_lookup_idx` (`username`,`ip`,`attempted_at`),
  KEY `login_attempts_username_index` (`username`),
  KEY `login_attempts_ip_index` (`ip`),
  KEY `login_attempts_attempted_at_index` (`attempted_at`)
) ENGINE=InnoDB AUTO_INCREMENT=76 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `login_attempts`
--

LOCK TABLES `login_attempts` WRITE;
/*!40000 ALTER TABLE `login_attempts` DISABLE KEYS */;
INSERT INTO `login_attempts` VALUES (1,'demo.admin','192.168.144.1',1,'2026-12-30 22:57:25'),(2,'demo.admin','192.168.144.1',1,'2026-12-30 23:05:37'),(3,'demo.admin','192.168.144.1',0,'2026-12-30 23:07:08'),(4,'demo.admin','192.168.144.1',1,'2026-12-30 23:07:36'),(5,'demo.admin','192.168.144.1',0,'2026-12-30 23:07:54'),(6,'demo.admin','192.168.144.1',1,'2026-12-30 23:08:26'),(7,'demo.admin','192.168.144.1',1,'2026-12-30 23:08:27'),(8,'demo.admin','192.168.144.1',0,'2026-12-30 23:08:42'),(9,'demo.admin','192.168.144.1',1,'2026-12-30 23:09:07'),(10,'demo.admin','192.168.144.1',1,'2026-12-30 23:09:19'),(11,'demo.manager','192.168.144.1',1,'2026-12-30 23:09:49'),(12,'demo.employee','192.168.144.1',1,'2026-12-30 23:09:51'),(13,'demo.payroll','192.168.144.1',1,'2026-12-30 23:09:52'),(14,'demo.payroll.approver','192.168.144.1',1,'2026-12-30 23:09:54'),(15,'demo.payroll.publisher','192.168.144.1',1,'2026-12-30 23:09:56'),(16,'demo.admin','192.168.144.1',1,'2026-12-30 23:12:16'),(17,'demo.admin','192.168.144.1',1,'2026-12-30 23:12:23'),(18,'demo.admin','192.168.144.1',1,'2026-12-30 23:13:13'),(19,'demo.admin','192.168.144.1',1,'2026-12-30 23:13:29'),(20,'demo.hr','192.168.144.1',1,'2026-12-30 23:14:02'),(21,'demo.admin','192.168.144.1',1,'2026-12-30 23:14:04'),(22,'demo.admin','192.168.144.1',1,'2026-12-30 23:14:26'),(23,'demo.hr','192.168.144.1',1,'2026-12-30 23:14:27'),(24,'demo.hr','192.168.144.1',1,'2026-12-30 23:15:05'),(25,'demo.admin','192.168.144.1',1,'2026-12-30 23:15:07'),(26,'demo.admin','192.168.144.1',1,'2026-12-30 23:15:21'),(27,'demo.hr','192.168.144.1',1,'2026-12-30 23:15:38'),(28,'demo.hr','192.168.144.1',1,'2026-12-30 23:16:20'),(29,'demo.admin','192.168.144.1',1,'2026-12-30 23:17:03'),(30,'demo.hr','192.168.144.1',1,'2026-12-30 23:17:05'),(31,'demo.admin','192.168.144.1',1,'2026-12-30 23:17:15'),(32,'demo.admin','192.168.144.1',1,'2026-12-30 23:18:01'),(33,'demo.admin','192.168.144.1',1,'2026-12-30 23:18:09'),(34,'demo.admin','192.168.144.1',1,'2026-12-30 23:18:18'),(35,'demo.hr','192.168.144.1',1,'2026-12-30 23:18:22'),(36,'demo.hr','192.168.144.1',1,'2026-12-30 23:18:34'),(37,'demo.admin','192.168.144.1',1,'2026-12-30 23:19:31'),(38,'demo.hr','192.168.144.1',1,'2026-12-30 23:19:34'),(39,'demo.manager','192.168.144.1',1,'2026-12-30 23:19:37'),(40,'demo.employee','192.168.144.1',1,'2026-12-30 23:19:39'),(41,'demo.admin','192.168.144.1',1,'2026-12-30 23:20:04'),(42,'demo.admin','192.168.144.1',1,'2026-12-30 23:20:43'),(43,'demo.hr','192.168.144.1',1,'2026-12-30 23:20:44'),(44,'demo.admin','192.168.144.1',1,'2026-12-30 23:21:01'),(45,'demo.hr','192.168.144.1',1,'2026-12-30 23:21:02'),(46,'demo.admin','192.168.144.1',1,'2026-12-30 23:21:16'),(47,'demo.hr','192.168.144.1',1,'2026-12-30 23:21:53'),(48,'demo.admin','192.168.144.1',1,'2026-12-30 23:21:54'),(49,'demo.admin','192.168.144.1',1,'2026-12-30 23:22:05'),(50,'demo.hr','192.168.144.1',1,'2026-12-30 23:22:09'),(51,'demo.admin','192.168.144.1',1,'2026-12-30 23:22:25'),(52,'demo.admin','192.168.144.1',1,'2026-12-30 23:23:03'),(53,'demo.admin','192.168.144.1',1,'2026-12-30 23:23:18'),(54,'demo.hr','192.168.144.1',1,'2026-12-30 23:23:20'),(55,'demo.admin','192.168.144.1',1,'2026-12-30 23:27:05'),(56,'demo.admin','192.168.144.1',1,'2026-12-30 23:27:50'),(57,'demo.admin','192.168.144.1',1,'2026-12-30 23:28:41'),(58,'demo.admin','192.168.144.1',1,'2026-12-30 23:28:50'),(59,'demo.admin','192.168.144.1',1,'2026-12-30 23:29:00'),(60,'demo.admin','192.168.144.1',1,'2026-12-30 23:29:27'),(61,'demo.admin','192.168.144.1',1,'2026-12-30 23:29:39'),(62,'demo.admin','192.168.144.1',1,'2026-12-30 23:29:55'),(63,'ai_test_r38_user','192.168.144.1',0,'2026-12-30 23:29:57'),(64,'demo.admin','192.168.144.1',1,'2026-12-30 23:30:55'),(65,'ai_test_r38_user','192.168.144.1',0,'2026-12-30 23:30:56'),(66,'demo.admin','192.168.144.1',1,'2026-12-30 23:31:47'),(67,'demo.admin','192.168.144.1',1,'2026-12-30 23:33:32'),(68,'demo.hr','192.168.144.1',1,'2026-12-30 23:33:35'),(69,'demo.manager','192.168.144.1',1,'2026-12-30 23:33:37'),(70,'demo.employee','192.168.144.1',1,'2026-12-30 23:33:39'),(71,'demo.payroll','192.168.144.1',1,'2026-12-30 23:33:40'),(72,'demo.admin','192.168.144.1',1,'2026-12-31 00:46:31'),(73,'demo.admin','192.168.144.1',1,'2026-12-31 00:47:13'),(74,'demo.admin','192.168.144.1',1,'2026-12-31 00:47:27'),(75,'demo.hr','192.168.144.1',1,'2026-12-31 00:47:30');
/*!40000 ALTER TABLE `login_attempts` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `menu_overrides`
--

DROP TABLE IF EXISTS `menu_overrides`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `menu_overrides` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `page_code` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `label` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `visible` tinyint(1) NOT NULL DEFAULT '1',
  `sort_order` int unsigned NOT NULL DEFAULT '0',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `menu_overrides_page_code_unique` (`page_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `menu_overrides`
--

LOCK TABLES `menu_overrides` WRITE;
/*!40000 ALTER TABLE `menu_overrides` DISABLE KEYS */;
/*!40000 ALTER TABLE `menu_overrides` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `mfa_factors`
--

DROP TABLE IF EXISTS `mfa_factors`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `mfa_factors` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `type` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `secret_ciphertext` text COLLATE utf8mb4_unicode_ci,
  `credential_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `public_key` text COLLATE utf8mb4_unicode_ci,
  `label` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `confirmed_at` timestamp NULL DEFAULT NULL,
  `disabled_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `mfa_factor_credential_unique` (`user_id`,`credential_id`),
  KEY `mfa_factors_user_id_index` (`user_id`),
  KEY `mfa_factors_credential_id_index` (`credential_id`),
  KEY `mfa_factors_disabled_at_index` (`disabled_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `mfa_factors`
--

LOCK TABLES `mfa_factors` WRITE;
/*!40000 ALTER TABLE `mfa_factors` DISABLE KEYS */;
/*!40000 ALTER TABLE `mfa_factors` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `migration_issues`
--

DROP TABLE IF EXISTS `migration_issues`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `migration_issues` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned NOT NULL,
  `stg_id` bigint unsigned DEFAULT NULL,
  `severity` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `message` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_row_number` int unsigned DEFAULT NULL,
  `field` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `resolved_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `migration_issues_run_severity_idx` (`run_id`,`severity`),
  KEY `migration_issues_code_idx` (`code`,`created_at`),
  KEY `migration_issues_stg_id_index` (`stg_id`),
  CONSTRAINT `migration_issues_run_id_foreign` FOREIGN KEY (`run_id`) REFERENCES `migration_runs` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `migration_issues`
--

LOCK TABLES `migration_issues` WRITE;
/*!40000 ALTER TABLE `migration_issues` DISABLE KEYS */;
INSERT INTO `migration_issues` VALUES (1,1,NULL,'ERROR','RECONCILIATION_COUNT_MISMATCH','Reconciliation count differs by -1 (target minus source).',NULL,NULL,NULL,'2026-12-30 22:58:12');
/*!40000 ALTER TABLE `migration_issues` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `migration_runs`
--

DROP TABLE IF EXISTS `migration_runs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `migration_runs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `domain` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_file` text COLLATE utf8mb4_unicode_ci,
  `source_file_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `mapping_hash` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mode` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `rows_read` int unsigned NOT NULL DEFAULT '0',
  `rows_valid` int unsigned NOT NULL DEFAULT '0',
  `rows_created` int unsigned NOT NULL DEFAULT '0',
  `rows_updated` int unsigned NOT NULL DEFAULT '0',
  `rows_skipped` int unsigned NOT NULL DEFAULT '0',
  `rows_failed` int unsigned NOT NULL DEFAULT '0',
  `started_at` timestamp NULL DEFAULT NULL,
  `finished_at` timestamp NULL DEFAULT NULL,
  `report_json` json DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `migration_runs_domain_file_idx` (`domain`,`source_file_hash`),
  KEY `migration_runs_status_index` (`status`)
) ENGINE=InnoDB AUTO_INCREMENT=7 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `migration_runs`
--

LOCK TABLES `migration_runs` WRITE;
/*!40000 ALTER TABLE `migration_runs` DISABLE KEYS */;
INSERT INTO `migration_runs` VALUES (1,'organizations','/var/www/html/backend/database/migration-fixtures/known-good/organizations.csv','d519ef2a15c6557706aa0308ce620f65154649b9d15a0c88ad3daa24cb1f6f82','171ae3b866941186c75f7ef6b42547b89b67be84a18d8ce65f9bf47b83377c06','APPLY','APPLIED',8,8,4,3,1,0,'2026-12-30 22:55:22','2026-12-30 22:55:22','{\"domain\": \"organizations\", \"target\": \"DATABASE\", \"rows_read\": 8, \"rows_valid\": 8, \"rows_failed\": 0, \"transaction\": \"COMMITTED\", \"rows_created\": 4, \"rows_skipped\": 1, \"rows_updated\": 3, \"reconciliation\": {\"domain\": \"organizations\", \"passed\": false, \"run_id\": 1, \"differences\": {\"count\": -1}, \"source_sums\": [], \"target_sums\": [], \"generated_at\": \"2026-12-30T22:58:12Z\", \"source_count\": 8, \"target_count\": 7}}','2026-12-30 22:55:22','2026-12-30 22:58:12'),(2,'people','/var/www/html/backend/database/migration-fixtures/known-good/people.csv','c95d137e0a2a52a8201bbb063fa9ad124739c2446ea21f2e128398c5aad46635','171ae3b866941186c75f7ef6b42547b89b67be84a18d8ce65f9bf47b83377c06','APPLY','APPLIED',12,12,12,0,0,0,'2026-12-30 22:55:22','2026-12-30 22:55:22','{\"domain\": \"people\", \"target\": \"DATABASE\", \"rows_read\": 12, \"rows_valid\": 12, \"rows_failed\": 0, \"transaction\": \"COMMITTED\", \"rows_created\": 12, \"rows_skipped\": 0, \"rows_updated\": 0, \"reconciliation\": {\"domain\": \"people\", \"passed\": true, \"run_id\": 2, \"differences\": [], \"source_sums\": [], \"target_sums\": [], \"generated_at\": \"2026-12-30T22:58:12Z\", \"source_count\": 12, \"target_count\": 12}}','2026-12-30 22:55:22','2026-12-30 22:58:12'),(3,'assignments','/var/www/html/backend/database/migration-fixtures/known-good/assignments.csv','ce7086a06748824ff737a4d649ea15c2d2126d2522ee2ac698a231296bc86b36','171ae3b866941186c75f7ef6b42547b89b67be84a18d8ce65f9bf47b83377c06','APPLY','APPLIED',12,12,12,0,0,0,'2026-12-30 22:55:22','2026-12-30 22:55:23','{\"domain\": \"assignments\", \"target\": \"DATABASE\", \"rows_read\": 12, \"rows_valid\": 12, \"rows_failed\": 0, \"transaction\": \"COMMITTED\", \"rows_created\": 12, \"rows_skipped\": 0, \"rows_updated\": 0, \"reconciliation\": {\"domain\": \"assignments\", \"passed\": true, \"run_id\": 3, \"differences\": [], \"source_sums\": [], \"target_sums\": [], \"generated_at\": \"2026-12-30T22:58:12Z\", \"source_count\": 12, \"target_count\": 12}}','2026-12-30 22:55:22','2026-12-30 22:58:12'),(4,'terms','/var/www/html/backend/database/migration-fixtures/known-good/terms.csv','3ca40e11236e89f074f7b0d6aabedb3a7e653e5d8067f822eb3425f4278dfb05','171ae3b866941186c75f7ef6b42547b89b67be84a18d8ce65f9bf47b83377c06','APPLY','APPLIED',12,12,12,0,0,0,'2026-12-30 22:55:23','2026-12-30 22:55:23','{\"domain\": \"terms\", \"target\": \"DATABASE\", \"rows_read\": 12, \"rows_valid\": 12, \"rows_failed\": 0, \"transaction\": \"COMMITTED\", \"rows_created\": 12, \"rows_skipped\": 0, \"rows_updated\": 0, \"reconciliation\": {\"domain\": \"terms\", \"passed\": true, \"run_id\": 4, \"differences\": [], \"source_sums\": [], \"target_sums\": [], \"generated_at\": \"2026-12-30T22:58:12Z\", \"source_count\": 12, \"target_count\": 12}}','2026-12-30 22:55:23','2026-12-30 22:58:12'),(5,'leave_openings','/var/www/html/backend/database/migration-fixtures/known-good/leave_openings.csv','e20ae25f35e9355131db799b2d87f4dd39a76cab1451e4c8c240f3d5be1742de','171ae3b866941186c75f7ef6b42547b89b67be84a18d8ce65f9bf47b83377c06','APPLY','APPLIED',12,12,12,0,0,0,'2026-12-30 22:55:23','2026-12-30 22:55:23','{\"domain\": \"leave_openings\", \"target\": \"DATABASE\", \"rows_read\": 12, \"rows_valid\": 12, \"rows_failed\": 0, \"transaction\": \"COMMITTED\", \"rows_created\": 12, \"rows_skipped\": 0, \"rows_updated\": 0, \"reconciliation\": {\"domain\": \"leave_openings\", \"passed\": true, \"run_id\": 5, \"differences\": [], \"source_sums\": {\"quantity_minutes\": 57600}, \"target_sums\": {\"quantity_minutes\": 57600}, \"generated_at\": \"2026-12-30T22:58:12Z\", \"source_count\": 12, \"target_count\": 12}}','2026-12-30 22:55:23','2026-12-30 22:58:12'),(6,'payroll_ytd','/var/www/html/backend/database/migration-fixtures/known-good/payroll_ytd.csv','2bca5a6de2b42bbb605c826808aa635a46e931ad5db4429f12d95a3f1f5a36f7','171ae3b866941186c75f7ef6b42547b89b67be84a18d8ce65f9bf47b83377c06','APPLY','APPLIED',12,12,12,0,0,0,'2026-12-30 22:55:23','2026-12-30 22:55:24','{\"domain\": \"payroll_ytd\", \"target\": \"DATABASE\", \"rows_read\": 12, \"rows_valid\": 12, \"rows_failed\": 0, \"transaction\": \"COMMITTED\", \"rows_created\": 12, \"rows_skipped\": 0, \"rows_updated\": 0, \"reconciliation\": {\"domain\": \"payroll_ytd\", \"passed\": true, \"run_id\": 6, \"differences\": [], \"source_sums\": {\"hf_cents\": 299000, \"si_cents\": 598000, \"net_cents\": 8881000, \"gross_cents\": 10100000, \"taxable_cents\": 10100000, \"tax_withheld_cents\": 322000}, \"target_sums\": {\"hf_cents\": 299000, \"si_cents\": 598000, \"net_cents\": 8881000, \"gross_cents\": 10100000, \"taxable_cents\": 10100000, \"tax_withheld_cents\": 322000}, \"generated_at\": \"2026-12-30T22:58:12Z\", \"source_count\": 12, \"target_count\": 12}}','2026-12-30 22:55:23','2026-12-30 22:58:12');
/*!40000 ALTER TABLE `migration_runs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `migration_shadow_rows`
--

DROP TABLE IF EXISTS `migration_shadow_rows`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `migration_shadow_rows` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `domain` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `natural_key` varchar(191) COLLATE utf8mb4_unicode_ci NOT NULL,
  `migration_run_id` bigint unsigned NOT NULL,
  `source_id` bigint unsigned DEFAULT NULL,
  `data_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `payload_json` json NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `migration_shadow_rows_domain_natural_key_unique` (`domain`,`natural_key`),
  KEY `migration_shadow_rows_migration_run_id_index` (`migration_run_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `migration_shadow_rows`
--

LOCK TABLES `migration_shadow_rows` WRITE;
/*!40000 ALTER TABLE `migration_shadow_rows` DISABLE KEYS */;
/*!40000 ALTER TABLE `migration_shadow_rows` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `migrations`
--

DROP TABLE IF EXISTS `migrations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `migrations` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `migration` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `batch` int NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=140 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `migrations`
--

LOCK TABLES `migrations` WRITE;
/*!40000 ALTER TABLE `migrations` DISABLE KEYS */;
INSERT INTO `migrations` VALUES (1,'0001_01_01_000000_create_users_table',1),(2,'0001_01_01_000001_create_cache_table',1),(3,'0001_01_01_000002_create_jobs_table',1),(4,'2026_11_23_000001_create_audit_events_table',1),(5,'2026_11_23_000002_create_outbox_events_table',1),(6,'2026_11_23_000003_create_idempotency_keys_table',1),(7,'2026_11_23_000004_create_file_objects_table',1),(8,'2026_11_23_000010_create_organization_tables',1),(9,'2026_11_23_000011_create_people_tables',1),(10,'2026_11_23_000100_create_workflow_tables',1),(11,'2026_11_23_100000_create_iam_tables',1),(12,'2026_11_23_100001_create_migration_runs_tables',1),(13,'2026_11_23_100001_create_time_calendar_tables',1),(14,'2026_11_23_100002_create_attendance_tables',1),(15,'2026_11_23_100002_create_feature_flags_table',1),(16,'2026_11_23_100003_create_leave_tables',1),(17,'2026_11_23_100003_create_retention_tables',1),(18,'2026_11_23_100004_create_demo_datasets_table',1),(19,'2026_11_23_110000_create_engagement_tables',1),(20,'2026_11_23_110001_create_reporting_tables',1),(21,'2026_11_23_200000_add_salary_fields_to_employment_terms',1),(22,'2026_11_23_200000_create_payroll_run_tables',1),(23,'2026_11_23_200001_add_payroll_salary_to_employment_terms',1),(24,'2026_11_23_200100_create_lifecycle_tables',1),(25,'2026_11_23_200200_create_talent_tables',1),(26,'2026_11_24_000001_widen_dashboard_snapshot_reason',1),(27,'2026_11_25_000001_add_mfa_challenge_to_sessions',1),(28,'2026_11_25_050319_replace_authority_binding_unique_with_version',1),(29,'2026_11_25_051425_create_employee_profile_tables',1),(30,'2026_11_25_052625_create_employment_contracts_table',1),(31,'2026_11_25_053000_add_headcount_limit_to_org_units',1),(32,'2026_11_25_054000_create_requisition_openings_table',1),(33,'2026_11_25_055000_create_overtime_settlements_table',1),(34,'2026_11_25_055500_create_attendance_period_closures_table',1),(35,'2026_11_25_060000_add_travel_details_to_business_trip_records',1),(36,'2026_11_25_100000_create_platform_kernel_tables',1),(37,'2026_11_25_101000_create_contract_templates_table',1),(38,'2026_11_25_102000_create_overtime_requests_table',1),(39,'2026_11_25_103000_create_performance_cycle_detail_tables',1),(40,'2026_11_25_105000_create_employee_compensations_table',1),(41,'2026_11_25_106000_create_position_qualifications_and_grades_tables',1),(42,'2026_11_25_107000_create_attendance_schedule_and_device_tables',1),(43,'2026_11_25_108000_create_travel_policy_and_expense_tables',1),(44,'2026_11_25_110000_create_iam_governance_policy_tables',1),(45,'2026_11_25_110100_create_platform_governance_tables',1),(46,'2026_11_25_111000_create_notice_governance_tables',1),(47,'2026_11_25_111100_create_benefit_tables',1),(48,'2026_11_25_112000_create_training_lifecycle_tables',1),(49,'2026_11_25_113000_extend_reporting_definitions_and_subscriptions',1),(50,'2026_11_25_114000_create_recruitment_funnel_tables',1),(51,'2026_11_26_000050_create_company_profile',1),(52,'2026_11_26_000100_create_role_pages_table',1),(53,'2026_11_26_000200_add_soft_deletes_to_employment_contracts',1),(54,'2026_11_26_000210_add_employee_archive_columns',1),(55,'2026_11_26_000300_migrate_legal_entity_bindings_to_company',1),(56,'2026_11_26_000320_drop_tenant_and_legal_entity_columns',1),(57,'2026_11_27_000100_add_anchor_id_to_role_capabilities',1),(58,'2026_11_27_000100_create_leave_policy_versions_table',1),(59,'2026_11_27_000150_add_payroll_item_versions',1),(60,'2026_11_27_000201_add_manager_employment_id_to_org_units',1),(61,'2026_11_27_000202_create_org_unit_headcount_versions',1),(62,'2026_11_27_000310_create_candidate_applications',1),(63,'2026_11_27_000320_add_session_id_to_training_exams',1),(64,'2026_11_27_000321_add_onboarding_case_id_to_candidate_conversions',1),(65,'2026_11_27_000330_add_offer_id_to_lifecycle_intents',1),(66,'2026_11_27_000430_add_notice_reminders',1),(67,'2026_11_27_000701_add_ledger_and_effect_snapshots_to_lifecycle_intents',1),(68,'2026_11_27_000801_add_contract_detail_fields',1),(69,'2026_11_27_000900_create_overtime_policy_versions_and_request_snapshots',1),(70,'2026_11_27_001001_create_travel_change_and_attendance_tables',1),(71,'2026_11_27_001100_create_performance_result_snapshots',1),(72,'2026_11_27_001200_create_notice_audience_snapshots',1),(73,'2026_11_28_000100_create_platform_installation_states',1),(74,'2026_11_28_000200_add_version_to_roles',1),(75,'2026_11_28_000300_add_agreed_terms_to_employment_contract_versions',1),(76,'2026_11_28_000400_extend_employee_compensations_for_execution',1),(77,'2026_11_28_000500_create_time_payroll_fact_versions',1),(78,'2026_11_28_000600_add_payroll_treatment_to_leave_policies',1),(79,'2026_11_28_000700_extend_notification_delivery_and_notice_expiry',1),(80,'2026_11_28_000710_add_notification_event_key',1),(81,'2026_11_28_000720_add_notification_delivery_claim',1),(82,'2026_11_28_000900_create_time_period_locks',1),(83,'2026_11_28_001000_create_people_onboarding_drafts',1),(84,'2026_11_28_001010_add_pending_unique_key_to_people_onboarding_drafts',1),(85,'2026_11_28_001100_add_unique_reversal_to_effects',1),(86,'2026_11_28_001300_create_payroll_run_members',1),(87,'2026_11_28_001310_add_orthogonal_payroll_states',1),(88,'2026_11_28_001320_allow_ytd_stamp_after_disbursement',1),(89,'2026_11_28_001400_create_payroll_ytd_ledger',1),(90,'2026_11_28_001410_add_correction_chain_identity',1),(91,'2026_11_28_001420_remove_tenant_from_ytd_ledger',1),(92,'2026_11_28_001430_add_correction_target_amounts',1),(93,'2026_11_28_001440_add_benefit_multi_plan_and_reversals',1),(94,'2026_11_28_001450_add_performance_bonus_mappings',1),(95,'2026_11_28_001460_add_salary_scheme_to_offers',1),(96,'2026_11_28_001470_create_training_exam_attempts',1),(97,'2026_11_28_001480_add_formula_json_to_payroll_scheme_items',1),(98,'2026_11_28_001490_create_payroll_rule_versions',1),(99,'2026_11_28_001500_create_timeoff_ledger_entries',1),(100,'2026_11_28_001510_add_correction_void_state',1),(101,'2026_11_28_001520_backfill_installation_state_for_upgrades',1),(102,'2026_11_29_000100_create_v25_import_platform',1),(103,'2026_11_29_000200_retire_employee_self_service',1),(104,'2026_11_29_000300_add_mode_to_import_jobs',1),(105,'2026_11_29_000400_add_enrollment_revision_versioning',1),(106,'2026_11_30_100000_create_v27_iam_catalog_tables',1),(107,'2026_11_30_100100_evolve_v27_iam_authorization',1),(108,'2026_11_30_100200_add_description_to_iam_pages',1),(109,'2026_11_30_100300_add_origin_to_iam_pages',1),(110,'2026_12_02_000100_bridge_v27_granular_iam_capabilities',1),(111,'2026_12_02_000200_retire_v27_legacy_capabilities',1),(112,'2026_12_02_000300_add_v27_iam_date_shadow_columns',1),(113,'2026_12_03_193956_add_notice_aggregates_and_revision_provenance',1),(114,'2026_12_04_000100_allow_null_authority_binding_valid_to',1),(115,'2026_12_04_000200_localize_v27_role_presets',1),(116,'2026_12_04_000300_localize_v27_detail_page_names',1),(117,'2026_12_04_000400_localize_v27_capability_metadata',1),(118,'2026_12_04_000500_create_iam_catalog_publication_guard',1),(119,'2026_12_05_000100_create_iam_ui_business_permissions_tables',1),(120,'2026_12_05_000200_keep_iam_ui_permission_publication_overrides',1),(121,'2026_12_06_000100_add_origin_to_iam_ui_permissions',1),(122,'2026_12_07_000100_drop_user_role_anchors',1),(123,'2026_12_07_141001_add_metric_to_reporting_projection_identity',1),(124,'2026_12_07_141812_create_attendance_recalculation_jobs',1),(125,'2026_12_07_160200_create_payroll_export_artifacts',1),(126,'2026_12_09_000100_create_employment_archive_periods',1),(127,'2026_12_09_000200_backfill_employment_archive_periods',1),(128,'2026_12_13_000200_add_owner_employment_id_to_recruitment_requisitions',1),(129,'2026_12_13_170000_add_notice_publication_schedule',1),(130,'2026_12_14_071434_create_notice_publication_intents_table',1),(131,'2026_12_15_000100_add_link_purpose_to_employment_user_links',1),(132,'2026_12_16_000100_add_link_purpose_to_employment_user_links_unique',1),(133,'2026_12_16_000200_repair_historical_user_roles',1),(134,'2026_12_16_000300_add_active_payroll_run_unique',1),(135,'2026_12_19_180000_add_payroll_run_id_to_overtime_records',1),(136,'2026_12_23_230000_add_profile_retirement_effective_on',1),(137,'2026_12_23_230100_create_report_subscription_executions',1),(138,'2026_12_29_010000_add_effect_status_to_employee_change_requests',1),(139,'2026_12_30_010000_add_report_subscription_reliability',1);
/*!40000 ALTER TABLE `migrations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notice_acknowledgements`
--

DROP TABLE IF EXISTS `notice_acknowledgements`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notice_acknowledgements` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `notice_id` bigint unsigned NOT NULL,
  `user_id` bigint unsigned NOT NULL,
  `acknowledged_at` timestamp NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `notice_ack_unique` (`notice_id`,`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notice_acknowledgements`
--

LOCK TABLES `notice_acknowledgements` WRITE;
/*!40000 ALTER TABLE `notice_acknowledgements` DISABLE KEYS */;
/*!40000 ALTER TABLE `notice_acknowledgements` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notice_aggregates`
--

DROP TABLE IF EXISTS `notice_aggregates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notice_aggregates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `current_revision_id` bigint unsigned DEFAULT NULL,
  `trashed_at` timestamp NULL DEFAULT NULL,
  `trashed_by` bigint unsigned DEFAULT NULL,
  `trash_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `trash_previous_status` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `notice_aggregates_current_revision_id_index` (`current_revision_id`),
  KEY `notice_aggregates_trashed_at_index` (`trashed_at`)
) ENGINE=InnoDB AUTO_INCREMENT=10 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notice_aggregates`
--

LOCK TABLES `notice_aggregates` WRITE;
/*!40000 ALTER TABLE `notice_aggregates` DISABLE KEYS */;
INSERT INTO `notice_aggregates` VALUES (1,1,NULL,NULL,NULL,NULL,'2026-12-30 23:13:15','2026-12-30 23:13:15'),(2,2,NULL,NULL,NULL,NULL,'2026-12-30 23:17:04','2026-12-30 23:17:04'),(3,3,NULL,NULL,NULL,NULL,'2026-12-30 23:20:05','2026-12-30 23:20:05'),(4,4,NULL,NULL,NULL,NULL,'2026-12-30 23:21:02','2026-12-30 23:21:02'),(5,5,NULL,NULL,NULL,NULL,'2026-12-30 23:21:17','2026-12-30 23:21:17'),(6,6,NULL,NULL,NULL,NULL,'2026-12-30 23:22:08','2026-12-30 23:22:08'),(7,7,NULL,NULL,NULL,NULL,'2026-12-30 23:23:19','2026-12-30 23:23:19'),(8,8,NULL,NULL,NULL,NULL,'2026-12-30 23:29:29','2026-12-30 23:29:29'),(9,9,NULL,NULL,NULL,NULL,'2026-12-30 23:29:40','2026-12-30 23:29:40');
/*!40000 ALTER TABLE `notice_aggregates` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notice_audience_snapshots`
--

DROP TABLE IF EXISTS `notice_audience_snapshots`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notice_audience_snapshots` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `notice_id` bigint unsigned NOT NULL,
  `user_id` bigint unsigned NOT NULL,
  `recorded_at` timestamp NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `notice_audience_snapshot_unique` (`notice_id`,`user_id`),
  KEY `notice_audience_snapshots_notice_id_index` (`notice_id`)
) ENGINE=InnoDB AUTO_INCREMENT=50 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notice_audience_snapshots`
--

LOCK TABLES `notice_audience_snapshots` WRITE;
/*!40000 ALTER TABLE `notice_audience_snapshots` DISABLE KEYS */;
INSERT INTO `notice_audience_snapshots` VALUES (1,1,1,'2026-12-30 23:15:06'),(2,1,2,'2026-12-30 23:15:06'),(3,1,3,'2026-12-30 23:15:06'),(4,1,4,'2026-12-30 23:15:06'),(5,1,5,'2026-12-30 23:15:06'),(6,1,6,'2026-12-30 23:15:06'),(7,1,7,'2026-12-30 23:15:06'),(8,2,1,'2026-12-30 23:17:06'),(9,2,2,'2026-12-30 23:17:06'),(10,2,3,'2026-12-30 23:17:06'),(11,2,4,'2026-12-30 23:17:06'),(12,2,5,'2026-12-30 23:17:06'),(13,2,6,'2026-12-30 23:17:06'),(14,2,7,'2026-12-30 23:17:06'),(15,3,1,'2026-12-30 23:20:45'),(16,3,2,'2026-12-30 23:20:45'),(17,3,3,'2026-12-30 23:20:45'),(18,3,4,'2026-12-30 23:20:45'),(19,3,5,'2026-12-30 23:20:45'),(20,3,6,'2026-12-30 23:20:45'),(21,3,7,'2026-12-30 23:20:45'),(22,4,1,'2026-12-30 23:21:04'),(23,4,2,'2026-12-30 23:21:04'),(24,4,3,'2026-12-30 23:21:04'),(25,4,4,'2026-12-30 23:21:04'),(26,4,5,'2026-12-30 23:21:04'),(27,4,6,'2026-12-30 23:21:04'),(28,4,7,'2026-12-30 23:21:04'),(29,5,1,'2026-12-30 23:21:56'),(30,5,2,'2026-12-30 23:21:56'),(31,5,3,'2026-12-30 23:21:56'),(32,5,4,'2026-12-30 23:21:56'),(33,5,5,'2026-12-30 23:21:56'),(34,5,6,'2026-12-30 23:21:56'),(35,5,7,'2026-12-30 23:21:56'),(36,6,1,'2026-12-30 23:22:10'),(37,6,2,'2026-12-30 23:22:10'),(38,6,3,'2026-12-30 23:22:10'),(39,6,4,'2026-12-30 23:22:10'),(40,6,5,'2026-12-30 23:22:10'),(41,6,6,'2026-12-30 23:22:10'),(42,6,7,'2026-12-30 23:22:10'),(43,7,1,'2026-12-30 23:23:21'),(44,7,2,'2026-12-30 23:23:21'),(45,7,3,'2026-12-30 23:23:21'),(46,7,4,'2026-12-30 23:23:21'),(47,7,5,'2026-12-30 23:23:21'),(48,7,6,'2026-12-30 23:23:21'),(49,7,7,'2026-12-30 23:23:21');
/*!40000 ALTER TABLE `notice_audience_snapshots` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notice_publication_intents`
--

DROP TABLE IF EXISTS `notice_publication_intents`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notice_publication_intents` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `notice_id` bigint unsigned NOT NULL,
  `revision_no` int unsigned NOT NULL,
  `initiator_user_id` bigint unsigned NOT NULL,
  `initiator_auth_version` bigint unsigned NOT NULL,
  `authorized_at` timestamp NOT NULL,
  `planned_publish_at` timestamp NOT NULL,
  `authorization_valid_until` timestamp NULL DEFAULT NULL,
  `authorization_evidence_json` json NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SCHEDULED',
  `cancelled_at` timestamp NULL DEFAULT NULL,
  `cancelled_by` bigint unsigned DEFAULT NULL,
  `cancellation_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `executed_at` timestamp NULL DEFAULT NULL,
  `attempts` int unsigned NOT NULL DEFAULT '0',
  `last_error` text COLLATE utf8mb4_unicode_ci,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `notice_publication_notice_revision_unique` (`notice_id`,`revision_no`),
  KEY `notice_publication_due_idx` (`status`,`planned_publish_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notice_publication_intents`
--

LOCK TABLES `notice_publication_intents` WRITE;
/*!40000 ALTER TABLE `notice_publication_intents` DISABLE KEYS */;
/*!40000 ALTER TABLE `notice_publication_intents` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notice_reminders`
--

DROP TABLE IF EXISTS `notice_reminders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notice_reminders` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `notice_id` bigint unsigned NOT NULL,
  `user_id` bigint unsigned NOT NULL,
  `requested_by` bigint unsigned NOT NULL,
  `notification_id` bigint unsigned DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `notice_reminder_unique` (`notice_id`,`user_id`,`requested_by`),
  KEY `notice_reminder_notice_recorded_idx` (`notice_id`,`recorded_at`),
  KEY `notice_reminders_notice_id_index` (`notice_id`),
  KEY `notice_reminders_user_id_index` (`user_id`),
  KEY `notice_reminders_requested_by_index` (`requested_by`),
  KEY `notice_reminders_notification_id_index` (`notification_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notice_reminders`
--

LOCK TABLES `notice_reminders` WRITE;
/*!40000 ALTER TABLE `notice_reminders` DISABLE KEYS */;
/*!40000 ALTER TABLE `notice_reminders` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notice_templates`
--

DROP TABLE IF EXISTS `notice_templates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notice_templates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `body_template` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `variables_json` json NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PUBLISHED',
  `created_by` bigint unsigned NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `notice_templates_code_version_unique` (`code`,`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notice_templates`
--

LOCK TABLES `notice_templates` WRITE;
/*!40000 ALTER TABLE `notice_templates` DISABLE KEYS */;
/*!40000 ALTER TABLE `notice_templates` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notices`
--

DROP TABLE IF EXISTS `notices`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notices` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `title` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,
  `body` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `audience_json` json NOT NULL,
  `publish_at` timestamp NOT NULL,
  `retract_at` timestamp NULL DEFAULT NULL,
  `expires_at` timestamp NULL DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `requires_ack` tinyint(1) NOT NULL DEFAULT '0',
  `audience_count` int unsigned NOT NULL DEFAULT '0',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `approval_case_id` bigint unsigned DEFAULT NULL,
  `approved_at` timestamp NULL DEFAULT NULL,
  `approved_by` bigint unsigned DEFAULT NULL,
  `archived_at` timestamp NULL DEFAULT NULL,
  `archived_by` bigint unsigned DEFAULT NULL,
  `archive_previous_status` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `archive_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `template_id` bigint unsigned DEFAULT NULL,
  `template_version` bigint unsigned DEFAULT NULL,
  `template_code` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `aggregate_id` bigint unsigned DEFAULT NULL,
  `revision_no` int unsigned NOT NULL DEFAULT '1',
  `previous_revision_id` bigint unsigned DEFAULT NULL,
  `planned_publish_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `notices_aggregate_revision_unique` (`aggregate_id`,`revision_no`),
  KEY `notices_publish_at_index` (`publish_at`),
  KEY `notices_status_index` (`status`),
  KEY `notices_approval_case_id_index` (`approval_case_id`),
  KEY `notices_template_id_index` (`template_id`),
  KEY `notices_expires_at_index` (`expires_at`),
  KEY `notices_aggregate_id_index` (`aggregate_id`),
  KEY `notices_previous_revision_id_index` (`previous_revision_id`)
) ENGINE=InnoDB AUTO_INCREMENT=10 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notices`
--

LOCK TABLES `notices` WRITE;
/*!40000 ALTER TABLE `notices` DISABLE KEYS */;
INSERT INTO `notices` VALUES (1,'AI_TEST_20261230_R38_NOTICE','AI_TEST_R38_BODY','{\"type\": \"ALL\", \"label\": \"All employees\", \"role_codes\": [], \"org_unit_ids\": []}','2026-12-30 23:15:06',NULL,NULL,1,'PUBLISHED',0,7,'2026-12-30 23:13:15','2026-12-30 23:15:06',1,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,1,1,NULL,NULL),(2,'AI_TEST_20261230_R38_NOTICE2','AI_TEST_R38_B2','{\"type\": \"ALL\", \"label\": \"All employees\", \"role_codes\": [], \"org_unit_ids\": []}','2026-12-30 23:17:06',NULL,NULL,1,'PUBLISHED',0,7,'2026-12-30 23:17:04','2026-12-30 23:17:06',2,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,2,1,NULL,NULL),(3,'AI_TEST_20261230_R38_NOTICE3','AI_TEST_R38_B3','{\"type\": \"ALL\", \"label\": \"All employees\", \"role_codes\": [], \"org_unit_ids\": []}','2026-12-30 23:20:45',NULL,NULL,1,'PUBLISHED',0,7,'2026-12-30 23:20:05','2026-12-30 23:20:45',3,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,3,1,NULL,NULL),(4,'AI_TEST_20261230_R38_NOTICE4','AI_TEST_R38_B4','{\"type\": \"ALL\", \"label\": \"All employees\", \"role_codes\": [], \"org_unit_ids\": []}','2026-12-30 23:21:04',NULL,NULL,1,'PUBLISHED',0,7,'2026-12-30 23:21:02','2026-12-30 23:21:04',4,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,4,1,NULL,NULL),(5,'AI_TEST_20261230_R38_NOTICE5','AI_TEST_R38_B5','{\"type\": \"ALL\", \"label\": \"All employees\", \"role_codes\": [], \"org_unit_ids\": []}','2026-12-30 23:21:56',NULL,NULL,1,'PUBLISHED',0,7,'2026-12-30 23:21:17','2026-12-30 23:21:56',5,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,5,1,NULL,NULL),(6,'AI_TEST_20261230_R38_NOTICE6','AI_TEST_R38_B6','{\"type\": \"ALL\", \"label\": \"All employees\", \"role_codes\": [], \"org_unit_ids\": []}','2026-12-30 23:22:10',NULL,NULL,1,'PUBLISHED',0,7,'2026-12-30 23:22:08','2026-12-30 23:22:10',6,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,6,1,NULL,NULL),(7,'AI_TEST_20261230_R38_NOTICE7','AI_TEST_R38_B7','{\"type\": \"ALL\", \"label\": \"All employees\", \"role_codes\": [], \"org_unit_ids\": []}','2026-12-30 23:23:21',NULL,NULL,1,'PUBLISHED',0,7,'2026-12-30 23:23:19','2026-12-30 23:23:21',7,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,7,1,NULL,NULL),(8,'AI_TEST_20261230_R38_VALIDATION','b','{\"type\": \"ALL\", \"label\": \"All employees\", \"role_codes\": [], \"org_unit_ids\": []}','2026-12-30 23:29:29',NULL,NULL,1,'DRAFT',0,7,'2026-12-30 23:29:29','2026-12-30 23:29:29',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,8,1,NULL,NULL),(9,'AI_TEST_20261230_R38_DRAFT8','b','{\"type\": \"ALL\", \"label\": \"All employees\", \"role_codes\": [], \"org_unit_ids\": []}','2026-12-30 23:29:40',NULL,NULL,1,'PENDING_APPROVAL',0,7,'2026-12-30 23:29:40','2026-12-30 23:29:40',8,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,9,1,NULL,NULL);
/*!40000 ALTER TABLE `notices` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notification_deliveries`
--

DROP TABLE IF EXISTS `notification_deliveries`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notification_deliveries` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `notification_outbox_id` bigint unsigned NOT NULL,
  `notification_id` bigint unsigned DEFAULT NULL,
  `template_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `recipient_user_id` bigint unsigned NOT NULL,
  `channel` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `notification_type` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `payload_json` json DEFAULT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `attempts` int unsigned NOT NULL DEFAULT '0',
  `claim_token` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `claimed_at` timestamp NULL DEFAULT NULL,
  `provider_message_id` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_error` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sent_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `notification_deliveries_notification_outbox_id_unique` (`notification_outbox_id`),
  UNIQUE KEY `notification_delivery_notification_user_unique` (`notification_id`,`recipient_user_id`),
  KEY `notification_deliveries_status_index` (`status`),
  KEY `notification_delivery_notification_user_idx` (`notification_id`,`recipient_user_id`),
  KEY `notification_deliveries_claim_token_index` (`claim_token`),
  KEY `notification_deliveries_claimed_at_index` (`claimed_at`)
) ENGINE=InnoDB AUTO_INCREMENT=50 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notification_deliveries`
--

LOCK TABLES `notification_deliveries` WRITE;
/*!40000 ALTER TABLE `notification_deliveries` DISABLE KEYS */;
INSERT INTO `notification_deliveries` VALUES (1,1,1,'IN_APP_UNCONFIGURED',1,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:15:06','2026-12-30 23:15:06'),(2,2,2,'IN_APP_UNCONFIGURED',2,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:15:06','2026-12-30 23:15:06'),(3,3,3,'IN_APP_UNCONFIGURED',3,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:15:06','2026-12-30 23:15:06'),(4,4,4,'IN_APP_UNCONFIGURED',4,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:15:06','2026-12-30 23:15:06'),(5,5,5,'IN_APP_UNCONFIGURED',5,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:15:06','2026-12-30 23:15:06'),(6,6,6,'IN_APP_UNCONFIGURED',6,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:15:06','2026-12-30 23:15:06'),(7,7,7,'IN_APP_UNCONFIGURED',7,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:15:06','2026-12-30 23:15:06'),(8,8,8,'IN_APP_UNCONFIGURED',1,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:17:06','2026-12-30 23:17:06'),(9,9,9,'IN_APP_UNCONFIGURED',2,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:17:06','2026-12-30 23:17:06'),(10,10,10,'IN_APP_UNCONFIGURED',3,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:17:06','2026-12-30 23:17:06'),(11,11,11,'IN_APP_UNCONFIGURED',4,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:17:06','2026-12-30 23:17:06'),(12,12,12,'IN_APP_UNCONFIGURED',5,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:17:06','2026-12-30 23:17:06'),(13,13,13,'IN_APP_UNCONFIGURED',6,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:17:06','2026-12-30 23:17:06'),(14,14,14,'IN_APP_UNCONFIGURED',7,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:17:06','2026-12-30 23:17:06'),(15,15,15,'IN_APP_UNCONFIGURED',1,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:45'),(16,16,16,'IN_APP_UNCONFIGURED',2,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:45'),(17,17,17,'IN_APP_UNCONFIGURED',3,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:45'),(18,18,18,'IN_APP_UNCONFIGURED',4,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:46'),(19,19,19,'IN_APP_UNCONFIGURED',5,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:46'),(20,20,20,'IN_APP_UNCONFIGURED',6,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:46'),(21,21,21,'IN_APP_UNCONFIGURED',7,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:46'),(22,22,22,'IN_APP_UNCONFIGURED',1,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:04'),(23,23,23,'IN_APP_UNCONFIGURED',2,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:04'),(24,24,24,'IN_APP_UNCONFIGURED',3,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:04'),(25,25,25,'IN_APP_UNCONFIGURED',4,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:04'),(26,26,26,'IN_APP_UNCONFIGURED',5,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:04'),(27,27,27,'IN_APP_UNCONFIGURED',6,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:04'),(28,28,28,'IN_APP_UNCONFIGURED',7,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:04'),(29,29,29,'IN_APP_UNCONFIGURED',1,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:56','2026-12-30 23:21:56'),(30,30,30,'IN_APP_UNCONFIGURED',2,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:56','2026-12-30 23:21:56'),(31,31,31,'IN_APP_UNCONFIGURED',3,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:56','2026-12-30 23:21:56'),(32,32,32,'IN_APP_UNCONFIGURED',4,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:56','2026-12-30 23:21:56'),(33,33,33,'IN_APP_UNCONFIGURED',5,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:56','2026-12-30 23:21:56'),(34,34,34,'IN_APP_UNCONFIGURED',6,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:56','2026-12-30 23:21:56'),(35,35,35,'IN_APP_UNCONFIGURED',7,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:21:56','2026-12-30 23:21:56'),(36,36,36,'IN_APP_UNCONFIGURED',1,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:10'),(37,37,37,'IN_APP_UNCONFIGURED',2,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:10'),(38,38,38,'IN_APP_UNCONFIGURED',3,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:10'),(39,39,39,'IN_APP_UNCONFIGURED',4,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:10'),(40,40,40,'IN_APP_UNCONFIGURED',5,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:10'),(41,41,41,'IN_APP_UNCONFIGURED',6,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:10'),(42,42,42,'IN_APP_UNCONFIGURED',7,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:10'),(43,43,43,'IN_APP_UNCONFIGURED',1,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:23:21','2026-12-30 23:23:21'),(44,44,44,'IN_APP_UNCONFIGURED',2,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:23:21','2026-12-30 23:23:21'),(45,45,45,'IN_APP_UNCONFIGURED',3,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:23:21','2026-12-30 23:23:21'),(46,46,46,'IN_APP_UNCONFIGURED',4,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:23:21','2026-12-30 23:23:21'),(47,47,47,'IN_APP_UNCONFIGURED',5,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:23:21','2026-12-30 23:23:21'),(48,48,48,'IN_APP_UNCONFIGURED',6,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}','FAILED',1,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:23:21','2026-12-30 23:23:21'),(49,49,49,'IN_APP_UNCONFIGURED',7,'UNCONFIGURED','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}','FAILED',2,NULL,NULL,NULL,'NO_PROVIDER_CONFIGURED',NULL,'2026-12-30 23:23:21','2026-12-31 00:47:29');
/*!40000 ALTER TABLE `notification_deliveries` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notification_outbox`
--

DROP TABLE IF EXISTS `notification_outbox`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notification_outbox` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `event_key` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `template_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `recipient_user_id` bigint unsigned NOT NULL,
  `payload_json` json NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `notification_outbox_event_key_unique` (`event_key`),
  KEY `notification_outbox_status_index` (`status`)
) ENGINE=InnoDB AUTO_INCREMENT=50 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notification_outbox`
--

LOCK TABLES `notification_outbox` WRITE;
/*!40000 ALTER TABLE `notification_outbox` DISABLE KEYS */;
INSERT INTO `notification_outbox` VALUES (1,'notice-published:1:1','IN_APP_UNCONFIGURED',1,'{\"payload\": {\"notice_id\": 1, \"requires_ack\": false}, \"notification_id\": 1, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:15:06','2026-12-30 23:15:06'),(2,'notice-published:1:2','IN_APP_UNCONFIGURED',2,'{\"payload\": {\"notice_id\": 1, \"requires_ack\": false}, \"notification_id\": 2, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:15:06','2026-12-30 23:15:06'),(3,'notice-published:1:3','IN_APP_UNCONFIGURED',3,'{\"payload\": {\"notice_id\": 1, \"requires_ack\": false}, \"notification_id\": 3, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:15:06','2026-12-30 23:15:06'),(4,'notice-published:1:4','IN_APP_UNCONFIGURED',4,'{\"payload\": {\"notice_id\": 1, \"requires_ack\": false}, \"notification_id\": 4, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:15:06','2026-12-30 23:15:06'),(5,'notice-published:1:5','IN_APP_UNCONFIGURED',5,'{\"payload\": {\"notice_id\": 1, \"requires_ack\": false}, \"notification_id\": 5, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:15:06','2026-12-30 23:15:06'),(6,'notice-published:1:6','IN_APP_UNCONFIGURED',6,'{\"payload\": {\"notice_id\": 1, \"requires_ack\": false}, \"notification_id\": 6, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:15:06','2026-12-30 23:15:06'),(7,'notice-published:1:7','IN_APP_UNCONFIGURED',7,'{\"payload\": {\"notice_id\": 1, \"requires_ack\": false}, \"notification_id\": 7, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:15:06','2026-12-30 23:15:06'),(8,'notice-published:2:8','IN_APP_UNCONFIGURED',1,'{\"payload\": {\"notice_id\": 2, \"requires_ack\": false}, \"notification_id\": 8, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:17:06','2026-12-30 23:17:06'),(9,'notice-published:2:9','IN_APP_UNCONFIGURED',2,'{\"payload\": {\"notice_id\": 2, \"requires_ack\": false}, \"notification_id\": 9, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:17:06','2026-12-30 23:17:06'),(10,'notice-published:2:10','IN_APP_UNCONFIGURED',3,'{\"payload\": {\"notice_id\": 2, \"requires_ack\": false}, \"notification_id\": 10, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:17:06','2026-12-30 23:17:06'),(11,'notice-published:2:11','IN_APP_UNCONFIGURED',4,'{\"payload\": {\"notice_id\": 2, \"requires_ack\": false}, \"notification_id\": 11, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:17:06','2026-12-30 23:17:06'),(12,'notice-published:2:12','IN_APP_UNCONFIGURED',5,'{\"payload\": {\"notice_id\": 2, \"requires_ack\": false}, \"notification_id\": 12, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:17:06','2026-12-30 23:17:06'),(13,'notice-published:2:13','IN_APP_UNCONFIGURED',6,'{\"payload\": {\"notice_id\": 2, \"requires_ack\": false}, \"notification_id\": 13, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:17:06','2026-12-30 23:17:06'),(14,'notice-published:2:14','IN_APP_UNCONFIGURED',7,'{\"payload\": {\"notice_id\": 2, \"requires_ack\": false}, \"notification_id\": 14, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:17:06','2026-12-30 23:17:06'),(15,'notice-published:3:15','IN_APP_UNCONFIGURED',1,'{\"payload\": {\"notice_id\": 3, \"requires_ack\": false}, \"notification_id\": 15, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:20:45','2026-12-30 23:20:45'),(16,'notice-published:3:16','IN_APP_UNCONFIGURED',2,'{\"payload\": {\"notice_id\": 3, \"requires_ack\": false}, \"notification_id\": 16, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:20:45','2026-12-30 23:20:45'),(17,'notice-published:3:17','IN_APP_UNCONFIGURED',3,'{\"payload\": {\"notice_id\": 3, \"requires_ack\": false}, \"notification_id\": 17, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:20:45','2026-12-30 23:20:45'),(18,'notice-published:3:18','IN_APP_UNCONFIGURED',4,'{\"payload\": {\"notice_id\": 3, \"requires_ack\": false}, \"notification_id\": 18, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:20:45','2026-12-30 23:20:45'),(19,'notice-published:3:19','IN_APP_UNCONFIGURED',5,'{\"payload\": {\"notice_id\": 3, \"requires_ack\": false}, \"notification_id\": 19, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:20:45','2026-12-30 23:20:45'),(20,'notice-published:3:20','IN_APP_UNCONFIGURED',6,'{\"payload\": {\"notice_id\": 3, \"requires_ack\": false}, \"notification_id\": 20, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:20:45','2026-12-30 23:20:45'),(21,'notice-published:3:21','IN_APP_UNCONFIGURED',7,'{\"payload\": {\"notice_id\": 3, \"requires_ack\": false}, \"notification_id\": 21, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:20:45','2026-12-30 23:20:45'),(22,'notice-published:4:22','IN_APP_UNCONFIGURED',1,'{\"payload\": {\"notice_id\": 4, \"requires_ack\": false}, \"notification_id\": 22, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:04','2026-12-30 23:21:04'),(23,'notice-published:4:23','IN_APP_UNCONFIGURED',2,'{\"payload\": {\"notice_id\": 4, \"requires_ack\": false}, \"notification_id\": 23, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:04','2026-12-30 23:21:04'),(24,'notice-published:4:24','IN_APP_UNCONFIGURED',3,'{\"payload\": {\"notice_id\": 4, \"requires_ack\": false}, \"notification_id\": 24, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:04','2026-12-30 23:21:04'),(25,'notice-published:4:25','IN_APP_UNCONFIGURED',4,'{\"payload\": {\"notice_id\": 4, \"requires_ack\": false}, \"notification_id\": 25, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:04','2026-12-30 23:21:04'),(26,'notice-published:4:26','IN_APP_UNCONFIGURED',5,'{\"payload\": {\"notice_id\": 4, \"requires_ack\": false}, \"notification_id\": 26, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:04','2026-12-30 23:21:04'),(27,'notice-published:4:27','IN_APP_UNCONFIGURED',6,'{\"payload\": {\"notice_id\": 4, \"requires_ack\": false}, \"notification_id\": 27, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:04','2026-12-30 23:21:04'),(28,'notice-published:4:28','IN_APP_UNCONFIGURED',7,'{\"payload\": {\"notice_id\": 4, \"requires_ack\": false}, \"notification_id\": 28, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:04','2026-12-30 23:21:04'),(29,'notice-published:5:29','IN_APP_UNCONFIGURED',1,'{\"payload\": {\"notice_id\": 5, \"requires_ack\": false}, \"notification_id\": 29, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:56','2026-12-30 23:21:56'),(30,'notice-published:5:30','IN_APP_UNCONFIGURED',2,'{\"payload\": {\"notice_id\": 5, \"requires_ack\": false}, \"notification_id\": 30, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:56','2026-12-30 23:21:56'),(31,'notice-published:5:31','IN_APP_UNCONFIGURED',3,'{\"payload\": {\"notice_id\": 5, \"requires_ack\": false}, \"notification_id\": 31, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:56','2026-12-30 23:21:56'),(32,'notice-published:5:32','IN_APP_UNCONFIGURED',4,'{\"payload\": {\"notice_id\": 5, \"requires_ack\": false}, \"notification_id\": 32, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:56','2026-12-30 23:21:56'),(33,'notice-published:5:33','IN_APP_UNCONFIGURED',5,'{\"payload\": {\"notice_id\": 5, \"requires_ack\": false}, \"notification_id\": 33, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:56','2026-12-30 23:21:56'),(34,'notice-published:5:34','IN_APP_UNCONFIGURED',6,'{\"payload\": {\"notice_id\": 5, \"requires_ack\": false}, \"notification_id\": 34, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:56','2026-12-30 23:21:56'),(35,'notice-published:5:35','IN_APP_UNCONFIGURED',7,'{\"payload\": {\"notice_id\": 5, \"requires_ack\": false}, \"notification_id\": 35, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:21:56','2026-12-30 23:21:56'),(36,'notice-published:6:36','IN_APP_UNCONFIGURED',1,'{\"payload\": {\"notice_id\": 6, \"requires_ack\": false}, \"notification_id\": 36, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:22:10','2026-12-30 23:22:10'),(37,'notice-published:6:37','IN_APP_UNCONFIGURED',2,'{\"payload\": {\"notice_id\": 6, \"requires_ack\": false}, \"notification_id\": 37, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:22:10','2026-12-30 23:22:10'),(38,'notice-published:6:38','IN_APP_UNCONFIGURED',3,'{\"payload\": {\"notice_id\": 6, \"requires_ack\": false}, \"notification_id\": 38, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:22:10','2026-12-30 23:22:10'),(39,'notice-published:6:39','IN_APP_UNCONFIGURED',4,'{\"payload\": {\"notice_id\": 6, \"requires_ack\": false}, \"notification_id\": 39, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:22:10','2026-12-30 23:22:10'),(40,'notice-published:6:40','IN_APP_UNCONFIGURED',5,'{\"payload\": {\"notice_id\": 6, \"requires_ack\": false}, \"notification_id\": 40, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:22:10','2026-12-30 23:22:10'),(41,'notice-published:6:41','IN_APP_UNCONFIGURED',6,'{\"payload\": {\"notice_id\": 6, \"requires_ack\": false}, \"notification_id\": 41, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:22:10','2026-12-30 23:22:10'),(42,'notice-published:6:42','IN_APP_UNCONFIGURED',7,'{\"payload\": {\"notice_id\": 6, \"requires_ack\": false}, \"notification_id\": 42, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:22:10','2026-12-30 23:22:10'),(43,'notice-published:7:43','IN_APP_UNCONFIGURED',1,'{\"payload\": {\"notice_id\": 7, \"requires_ack\": false}, \"notification_id\": 43, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:23:21','2026-12-30 23:23:21'),(44,'notice-published:7:44','IN_APP_UNCONFIGURED',2,'{\"payload\": {\"notice_id\": 7, \"requires_ack\": false}, \"notification_id\": 44, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:23:21','2026-12-30 23:23:21'),(45,'notice-published:7:45','IN_APP_UNCONFIGURED',3,'{\"payload\": {\"notice_id\": 7, \"requires_ack\": false}, \"notification_id\": 45, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:23:21','2026-12-30 23:23:21'),(46,'notice-published:7:46','IN_APP_UNCONFIGURED',4,'{\"payload\": {\"notice_id\": 7, \"requires_ack\": false}, \"notification_id\": 46, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:23:21','2026-12-30 23:23:21'),(47,'notice-published:7:47','IN_APP_UNCONFIGURED',5,'{\"payload\": {\"notice_id\": 7, \"requires_ack\": false}, \"notification_id\": 47, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:23:21','2026-12-30 23:23:21'),(48,'notice-published:7:48','IN_APP_UNCONFIGURED',6,'{\"payload\": {\"notice_id\": 7, \"requires_ack\": false}, \"notification_id\": 48, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:23:21','2026-12-30 23:23:21'),(49,'notice-published:7:49','IN_APP_UNCONFIGURED',7,'{\"payload\": {\"notice_id\": 7, \"requires_ack\": false}, \"notification_id\": 49, \"notification_type\": \"NOTICE_PUBLISHED\"}','DISPATCHED','2026-12-30 23:23:21','2026-12-30 23:23:21');
/*!40000 ALTER TABLE `notification_outbox` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notification_templates`
--

DROP TABLE IF EXISTS `notification_templates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notification_templates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `channel` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'IN_APP',
  `subject` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,
  `body` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `notification_templates_code_unique` (`code`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notification_templates`
--

LOCK TABLES `notification_templates` WRITE;
/*!40000 ALTER TABLE `notification_templates` DISABLE KEYS */;
INSERT INTO `notification_templates` VALUES (1,'AI_TEST_R38_TMPL','IN_APP','AI_TEST_R38_SUBJ','AI_TEST_R38_BODY',1,1,'2026-12-30 23:32:48','2026-12-30 23:32:48'),(2,'AI_TEST_R38_UI','IN_APP','AI_TEST_R38_UI_SUBJ','AI_TEST_R38_UI_BODY',1,1,'2026-12-30 23:33:00','2026-12-30 23:33:00'),(3,'AI_TEST_R38_DENY','IN_APP','s','b',1,1,'2026-12-30 23:33:34','2026-12-30 23:33:34');
/*!40000 ALTER TABLE `notification_templates` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notifications`
--

DROP TABLE IF EXISTS `notifications`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notifications` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `event_key` varchar(191) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `payload_json` json NOT NULL,
  `read_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `notification_event_user_unique` (`event_key`,`user_id`),
  KEY `notifications_user_id_index` (`user_id`),
  KEY `notifications_read_at_index` (`read_at`)
) ENGINE=InnoDB AUTO_INCREMENT=50 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notifications`
--

LOCK TABLES `notifications` WRITE;
/*!40000 ALTER TABLE `notifications` DISABLE KEYS */;
INSERT INTO `notifications` VALUES (1,1,'notice-published:1','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}','2026-12-30 23:15:10','2026-12-30 23:15:06','2026-12-30 23:15:10'),(2,2,'notice-published:1','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}','2026-12-30 23:15:40','2026-12-30 23:15:06','2026-12-30 23:15:40'),(3,3,'notice-published:1','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}','2026-12-30 23:19:39','2026-12-30 23:15:06','2026-12-30 23:19:39'),(4,4,'notice-published:1','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}',NULL,'2026-12-30 23:15:06','2026-12-30 23:15:06'),(5,5,'notice-published:1','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}',NULL,'2026-12-30 23:15:06','2026-12-30 23:15:06'),(6,6,'notice-published:1','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}',NULL,'2026-12-30 23:15:06','2026-12-30 23:15:06'),(7,7,'notice-published:1','NOTICE_PUBLISHED','{\"notice_id\": 1, \"requires_ack\": false}',NULL,'2026-12-30 23:15:06','2026-12-30 23:15:06'),(8,1,'notice-published:2','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}','2026-12-30 23:17:18','2026-12-30 23:17:06','2026-12-30 23:17:18'),(9,2,'notice-published:2','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}','2026-12-30 23:18:24','2026-12-30 23:17:06','2026-12-30 23:18:24'),(10,3,'notice-published:2','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}','2026-12-30 23:19:39','2026-12-30 23:17:06','2026-12-30 23:19:39'),(11,4,'notice-published:2','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}',NULL,'2026-12-30 23:17:06','2026-12-30 23:17:06'),(12,5,'notice-published:2','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}',NULL,'2026-12-30 23:17:06','2026-12-30 23:17:06'),(13,6,'notice-published:2','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}',NULL,'2026-12-30 23:17:06','2026-12-30 23:17:06'),(14,7,'notice-published:2','NOTICE_PUBLISHED','{\"notice_id\": 2, \"requires_ack\": false}',NULL,'2026-12-30 23:17:06','2026-12-30 23:17:06'),(15,1,'notice-published:3','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}','2026-12-30 23:20:47','2026-12-30 23:20:45','2026-12-30 23:20:47'),(16,2,'notice-published:3','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:45'),(17,3,'notice-published:3','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:45'),(18,4,'notice-published:3','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:45'),(19,5,'notice-published:3','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:45'),(20,6,'notice-published:3','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:45'),(21,7,'notice-published:3','NOTICE_PUBLISHED','{\"notice_id\": 3, \"requires_ack\": false}',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:45'),(22,1,'notice-published:4','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}','2026-12-30 23:21:06','2026-12-30 23:21:04','2026-12-30 23:21:06'),(23,2,'notice-published:4','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:04'),(24,3,'notice-published:4','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:04'),(25,4,'notice-published:4','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:04'),(26,5,'notice-published:4','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:04'),(27,6,'notice-published:4','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:04'),(28,7,'notice-published:4','NOTICE_PUBLISHED','{\"notice_id\": 4, \"requires_ack\": false}',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:04'),(29,1,'notice-published:5','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}','2026-12-30 23:21:58','2026-12-30 23:21:56','2026-12-30 23:21:58'),(30,2,'notice-published:5','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}',NULL,'2026-12-30 23:21:56','2026-12-30 23:21:56'),(31,3,'notice-published:5','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}',NULL,'2026-12-30 23:21:56','2026-12-30 23:21:56'),(32,4,'notice-published:5','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}',NULL,'2026-12-30 23:21:56','2026-12-30 23:21:56'),(33,5,'notice-published:5','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}',NULL,'2026-12-30 23:21:56','2026-12-30 23:21:56'),(34,6,'notice-published:5','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}',NULL,'2026-12-30 23:21:56','2026-12-30 23:21:56'),(35,7,'notice-published:5','NOTICE_PUBLISHED','{\"notice_id\": 5, \"requires_ack\": false}',NULL,'2026-12-30 23:21:56','2026-12-30 23:21:56'),(36,1,'notice-published:6','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}','2026-12-30 23:23:06','2026-12-30 23:22:10','2026-12-30 23:23:06'),(37,2,'notice-published:6','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:10'),(38,3,'notice-published:6','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:10'),(39,4,'notice-published:6','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:10'),(40,5,'notice-published:6','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:10'),(41,6,'notice-published:6','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:10'),(42,7,'notice-published:6','NOTICE_PUBLISHED','{\"notice_id\": 6, \"requires_ack\": false}',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:10'),(43,1,'notice-published:7','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}','2026-12-30 23:23:23','2026-12-30 23:23:21','2026-12-30 23:23:23'),(44,2,'notice-published:7','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}',NULL,'2026-12-30 23:23:21','2026-12-30 23:23:21'),(45,3,'notice-published:7','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}',NULL,'2026-12-30 23:23:21','2026-12-30 23:23:21'),(46,4,'notice-published:7','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}',NULL,'2026-12-30 23:23:21','2026-12-30 23:23:21'),(47,5,'notice-published:7','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}',NULL,'2026-12-30 23:23:21','2026-12-30 23:23:21'),(48,6,'notice-published:7','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}',NULL,'2026-12-30 23:23:21','2026-12-30 23:23:21'),(49,7,'notice-published:7','NOTICE_PUBLISHED','{\"notice_id\": 7, \"requires_ack\": false}',NULL,'2026-12-30 23:23:21','2026-12-30 23:23:21');
/*!40000 ALTER TABLE `notifications` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `offers`
--

DROP TABLE IF EXISTS `offers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `offers` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `candidate_id` bigint unsigned NOT NULL,
  `requisition_id` bigint unsigned NOT NULL,
  `version` int unsigned NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `base_salary_minor` bigint unsigned NOT NULL,
  `salary_currency` char(3) COLLATE utf8mb4_unicode_ci NOT NULL,
  `salary_scheme_code` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `start_date` date NOT NULL,
  `case_id` bigint unsigned DEFAULT NULL,
  `onboarding_case_id` bigint unsigned DEFAULT NULL,
  `accepted_at` timestamp NULL DEFAULT NULL,
  `declined_at` timestamp NULL DEFAULT NULL,
  `superseded_by_id` bigint unsigned DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `offers_candidate_id_version_unique` (`candidate_id`,`version`),
  KEY `offers_candidate_id_index` (`candidate_id`),
  KEY `offers_requisition_id_index` (`requisition_id`),
  KEY `offers_case_id_index` (`case_id`),
  KEY `offers_onboarding_case_id_index` (`onboarding_case_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `offers`
--

LOCK TABLES `offers` WRITE;
/*!40000 ALTER TABLE `offers` DISABLE KEYS */;
/*!40000 ALTER TABLE `offers` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `onboarding_checklist_templates`
--

DROP TABLE IF EXISTS `onboarding_checklist_templates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `onboarding_checklist_templates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `task_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `required` tinyint(1) NOT NULL DEFAULT '1',
  `assignee_role` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sort_order` smallint unsigned NOT NULL DEFAULT '0',
  `recorded_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `onboarding_checklist_templates_task_code_unique` (`task_code`)
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `onboarding_checklist_templates`
--

LOCK TABLES `onboarding_checklist_templates` WRITE;
/*!40000 ALTER TABLE `onboarding_checklist_templates` DISABLE KEYS */;
INSERT INTO `onboarding_checklist_templates` VALUES (1,'ACCOUNT_PROVISION','开通用户账号与访问权限',1,'IT',0,'2026-12-30 22:54:50.000000'),(2,'CONTRACT_SIGNATURE','取得已签署的劳动合同',1,'HR',1,'2026-12-30 22:54:50.000000'),(3,'EQUIPMENT','准备办公设备与工位',0,'IT',2,'2026-12-30 22:54:50.000000'),(4,'PAYROLL_ENROLLMENT','办理薪资与福利登记',1,'PAYROLL',3,'2026-12-30 22:54:50.000000'),(5,'PROBATION_END_DATE','登记试用期结束日期',1,'HR',4,'2026-12-30 22:54:50.000000');
/*!40000 ALTER TABLE `onboarding_checklist_templates` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `org_unit_closure`
--

DROP TABLE IF EXISTS `org_unit_closure`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `org_unit_closure` (
  `ancestor_id` bigint unsigned NOT NULL,
  `descendant_id` bigint unsigned NOT NULL,
  `depth` smallint unsigned NOT NULL,
  `valid_from` date NOT NULL,
  `valid_to` date NOT NULL DEFAULT '9999-12-31',
  `recorded_at` datetime(6) NOT NULL,
  `superseded_at` datetime(6) DEFAULT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MANUAL',
  `source_id` bigint unsigned DEFAULT NULL,
  PRIMARY KEY (`ancestor_id`,`descendant_id`,`valid_from`),
  CONSTRAINT `org_unit_closure_valid_range_check` CHECK ((`valid_from` < `valid_to`))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `org_unit_closure`
--

LOCK TABLES `org_unit_closure` WRITE;
/*!40000 ALTER TABLE `org_unit_closure` DISABLE KEYS */;
INSERT INTO `org_unit_closure` VALUES (1,1,0,'2026-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(1,2,1,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(1,2,1,'2026-01-01','9999-12-31','2026-12-30 22:55:11.000000',NULL,'DEMO_SEED',NULL),(1,3,2,'2021-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(1,3,1,'2026-01-01','9999-12-31','2026-12-30 22:55:11.000000',NULL,'DEMO_SEED',NULL),(1,4,1,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(1,4,1,'2026-01-01','9999-12-31','2026-12-30 22:55:11.000000',NULL,'DEMO_SEED',NULL),(1,102,1,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(1,103,1,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(1,106,1,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(1,107,2,'2021-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(2,2,0,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(2,2,0,'2026-01-01','9999-12-31','2026-12-30 22:55:11.000000',NULL,'DEMO_SEED',NULL),(2,3,1,'2021-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(2,107,1,'2021-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(3,3,0,'2021-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(3,3,0,'2026-01-01','9999-12-31','2026-12-30 22:55:11.000000',NULL,'DEMO_SEED',NULL),(4,4,0,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(4,4,0,'2026-01-01','9999-12-31','2026-12-30 22:55:11.000000',NULL,'DEMO_SEED',NULL),(102,102,0,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(103,103,0,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(106,106,0,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL),(107,107,0,'2021-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',NULL);
/*!40000 ALTER TABLE `org_unit_closure` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `org_unit_headcount_versions`
--

DROP TABLE IF EXISTS `org_unit_headcount_versions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `org_unit_headcount_versions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `org_unit_id` bigint unsigned NOT NULL,
  `headcount_limit` int unsigned NOT NULL,
  `effective_from` date NOT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `recorded_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `org_unit_headcount_versions_unit_effective_unique` (`org_unit_id`,`effective_from`),
  KEY `org_unit_headcount_versions_org_unit_id_index` (`org_unit_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `org_unit_headcount_versions`
--

LOCK TABLES `org_unit_headcount_versions` WRITE;
/*!40000 ALTER TABLE `org_unit_headcount_versions` DISABLE KEYS */;
/*!40000 ALTER TABLE `org_unit_headcount_versions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `org_units`
--

DROP TABLE IF EXISTS `org_units`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `org_units` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `parent_id` bigint unsigned DEFAULT NULL,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `manager_employment_id` bigint unsigned DEFAULT NULL,
  `headcount_limit` int unsigned DEFAULT NULL,
  `valid_from` date NOT NULL,
  `valid_to` date NOT NULL DEFAULT '9999-12-31',
  `recorded_at` datetime(6) NOT NULL,
  `superseded_at` datetime(6) DEFAULT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MANUAL',
  `source_id` bigint unsigned DEFAULT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  `updated_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `org_units_code_unique` (`code`),
  KEY `org_units_parent_id_index` (`parent_id`),
  KEY `org_units_superseded_at_index` (`superseded_at`),
  KEY `org_units_manager_employment_id_index` (`manager_employment_id`),
  CONSTRAINT `org_units_valid_range_check` CHECK ((`valid_from` < `valid_to`))
) ENGINE=InnoDB AUTO_INCREMENT=108 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `org_units`
--

LOCK TABLES `org_units` WRITE;
/*!40000 ALTER TABLE `org_units` DISABLE KEYS */;
INSERT INTO `org_units` VALUES (1,NULL,'FACTORYHR-HQ','锦禾人事管理系统总部','COMPANY','ACTIVE',NULL,NULL,'2026-01-01','9999-12-31','2026-12-30 22:54:48.000000',NULL,'INSTALL',NULL,'2026-12-30 22:54:48.000000','2026-12-30 22:54:48.000000'),(2,1,'ORG-ENG','研发部','DEPARTMENT','ACTIVE',NULL,NULL,'2020-01-01','9999-12-31','2026-12-30 22:55:11.000000',NULL,'MIGRATION',4,'2026-12-30 22:55:11.000000','2026-12-30 22:55:11.000000'),(3,2,'ORG-PLATFORM','平台组','TEAM','ACTIVE',NULL,NULL,'2021-01-01','9999-12-31','2026-12-30 22:55:11.000000',NULL,'MIGRATION',8,'2026-12-30 22:55:11.000000','2026-12-30 22:55:11.000000'),(4,1,'ORG-SALES','销售部','DEPARTMENT','ACTIVE',NULL,NULL,'2020-01-01','9999-12-31','2026-12-30 22:55:11.000000',NULL,'MIGRATION',5,'2026-12-30 22:55:11.000000','2026-12-30 22:55:11.000000'),(102,1,'ORG-HR','人力资源部','DEPARTMENT','ACTIVE',NULL,NULL,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',2,NULL,NULL),(103,1,'ORG-FIN','财务部','DEPARTMENT','ACTIVE',NULL,NULL,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',3,NULL,NULL),(106,1,'ORG-OPS','运营部','DEPARTMENT','ACTIVE',NULL,NULL,'2020-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',6,NULL,NULL),(107,2,'ORG-TECH','技术组','TEAM','ACTIVE',NULL,NULL,'2021-01-01','9999-12-31','2026-12-30 22:55:22.000000',NULL,'MIGRATION',7,NULL,NULL);
/*!40000 ALTER TABLE `org_units` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `outbox_events`
--

DROP TABLE IF EXISTS `outbox_events`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `outbox_events` (
  `id` char(26) COLLATE utf8mb4_unicode_ci NOT NULL,
  `event_type` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `aggregate_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `aggregate_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `aggregate_version` bigint unsigned NOT NULL,
  `payload_json` json NOT NULL,
  `occurred_at` timestamp NOT NULL,
  `available_at` timestamp NOT NULL,
  `published_at` timestamp NULL DEFAULT NULL,
  `attempts` int unsigned NOT NULL DEFAULT '0',
  `last_error` text COLLATE utf8mb4_unicode_ci,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `outbox_aggregate_idx` (`aggregate_type`,`aggregate_id`,`aggregate_version`),
  KEY `outbox_events_event_type_index` (`event_type`),
  KEY `outbox_events_available_at_index` (`available_at`),
  KEY `outbox_events_published_at_index` (`published_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `outbox_events`
--

LOCK TABLES `outbox_events` WRITE;
/*!40000 ALTER TABLE `outbox_events` DISABLE KEYS */;
INSERT INTO `outbox_events` VALUES ('01mb4krqst466rg1a7wkdv2q62','engagement.notification.external.requested','notification','1',1,'{\"type\": \"NOTICE_PUBLISHED\", \"channel\": \"UNCONFIGURED\", \"notification_ids\": [1, 2, 3, 4, 5, 6, 7]}','2026-12-30 23:15:06','2026-12-30 23:15:06',NULL,0,NULL,'2026-12-30 23:15:06'),('01mb4kwcs336ka082j06hetwzw','engagement.notification.external.requested','notification','8',1,'{\"type\": \"NOTICE_PUBLISHED\", \"channel\": \"UNCONFIGURED\", \"notification_ids\": [8, 9, 10, 11, 12, 13, 14]}','2026-12-30 23:17:06','2026-12-30 23:17:06',NULL,0,NULL,'2026-12-30 23:17:06'),('01mb4m332rfxqr94c41w21k348','engagement.notification.external.requested','notification','15',1,'{\"type\": \"NOTICE_PUBLISHED\", \"channel\": \"UNCONFIGURED\", \"notification_ids\": [15, 16, 17, 18, 19, 20, 21]}','2026-12-30 23:20:45','2026-12-30 23:20:45',NULL,0,NULL,'2026-12-30 23:20:45'),('01mb4m3mz9awqwxdqnf0v97qqt','engagement.notification.external.requested','notification','22',1,'{\"type\": \"NOTICE_PUBLISHED\", \"channel\": \"UNCONFIGURED\", \"notification_ids\": [22, 23, 24, 25, 26, 27, 28]}','2026-12-30 23:21:04','2026-12-30 23:21:04',NULL,0,NULL,'2026-12-30 23:21:04'),('01mb4m57rgqyrexykxd69syzfw','engagement.notification.external.requested','notification','29',1,'{\"type\": \"NOTICE_PUBLISHED\", \"channel\": \"UNCONFIGURED\", \"notification_ids\": [29, 30, 31, 32, 33, 34, 35]}','2026-12-30 23:21:56','2026-12-30 23:21:56',NULL,0,NULL,'2026-12-30 23:21:56'),('01mb4m5nek5pmge2wrypwd5824','engagement.notification.external.requested','notification','36',1,'{\"type\": \"NOTICE_PUBLISHED\", \"channel\": \"UNCONFIGURED\", \"notification_ids\": [36, 37, 38, 39, 40, 41, 42]}','2026-12-30 23:22:10','2026-12-30 23:22:10',NULL,0,NULL,'2026-12-30 23:22:10'),('01mb4m7v6g71zpafj2r47g6shs','engagement.notification.external.requested','notification','43',1,'{\"type\": \"NOTICE_PUBLISHED\", \"channel\": \"UNCONFIGURED\", \"notification_ids\": [43, 44, 45, 46, 47, 48, 49]}','2026-12-30 23:23:21','2026-12-30 23:23:21',NULL,0,NULL,'2026-12-30 23:23:21');
/*!40000 ALTER TABLE `outbox_events` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `overtime_policy_versions`
--

DROP TABLE IF EXISTS `overtime_policy_versions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `overtime_policy_versions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `version` int unsigned NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PUBLISHED',
  `effective_from` date NOT NULL,
  `effective_to` date NOT NULL,
  `time_unit_minutes` smallint unsigned NOT NULL DEFAULT '30',
  `multiplier` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '1.500000',
  `statutory_holiday_multiplier` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '3.000000',
  `allow_pay` tinyint(1) NOT NULL DEFAULT '1',
  `allow_timeoff` tinyint(1) NOT NULL DEFAULT '1',
  `allocation` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'EMPLOYEE_CHOICE',
  `rounding` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'HALF_UP',
  `legal_basis` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `published_at` datetime(6) NOT NULL,
  `published_by` bigint unsigned NOT NULL,
  `retired_at` datetime(6) DEFAULT NULL,
  `retired_by` bigint unsigned DEFAULT NULL,
  `retire_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `overtime_policy_version_unique` (`version`),
  KEY `overtime_policy_effective_idx` (`effective_from`,`effective_to`),
  KEY `overtime_policy_state_idx` (`status`,`retired_at`,`effective_to`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `overtime_policy_versions`
--

LOCK TABLES `overtime_policy_versions` WRITE;
/*!40000 ALTER TABLE `overtime_policy_versions` DISABLE KEYS */;
/*!40000 ALTER TABLE `overtime_policy_versions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `overtime_records`
--

DROP TABLE IF EXISTS `overtime_records`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `overtime_records` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `business_date` date NOT NULL,
  `minutes` int NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `case_id` bigint unsigned DEFAULT NULL,
  `payroll_run_id` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `overtime_records_case_id_index` (`case_id`),
  KEY `overtime_records_payroll_run_id_index` (`payroll_run_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `overtime_records`
--

LOCK TABLES `overtime_records` WRITE;
/*!40000 ALTER TABLE `overtime_records` DISABLE KEYS */;
/*!40000 ALTER TABLE `overtime_records` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `overtime_requests`
--

DROP TABLE IF EXISTS `overtime_requests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `overtime_requests` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `business_date` date NOT NULL,
  `declared_minutes` int NOT NULL,
  `confirmed_minutes` int DEFAULT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'APPROVED',
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `case_id` bigint unsigned DEFAULT NULL,
  `overtime_record_id` bigint unsigned DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `policy_version_id` bigint unsigned DEFAULT NULL,
  `policy_snapshot_json` json DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `overtime_requests_employment_id_business_date_unique` (`employment_id`,`business_date`),
  UNIQUE KEY `overtime_requests_overtime_record_id_unique` (`overtime_record_id`),
  KEY `overtime_requests_case_id_index` (`case_id`),
  KEY `overtime_requests_policy_version_id_index` (`policy_version_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `overtime_requests`
--

LOCK TABLES `overtime_requests` WRITE;
/*!40000 ALTER TABLE `overtime_requests` DISABLE KEYS */;
/*!40000 ALTER TABLE `overtime_requests` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `overtime_settlements`
--

DROP TABLE IF EXISTS `overtime_settlements`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `overtime_settlements` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `overtime_record_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `method` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `minutes` int NOT NULL,
  `payroll_run_id` bigint unsigned DEFAULT NULL,
  `leave_ledger_entry_id` bigint unsigned DEFAULT NULL,
  `reason` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `overtime_settlements_overtime_record_id_unique` (`overtime_record_id`),
  KEY `overtime_settlements_employment_id_index` (`employment_id`),
  KEY `overtime_settlements_payroll_run_id_index` (`payroll_run_id`),
  KEY `overtime_settlements_leave_ledger_entry_id_index` (`leave_ledger_entry_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `overtime_settlements`
--

LOCK TABLES `overtime_settlements` WRITE;
/*!40000 ALTER TABLE `overtime_settlements` DISABLE KEYS */;
/*!40000 ALTER TABLE `overtime_settlements` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `password_reset_tokens`
--

DROP TABLE IF EXISTS `password_reset_tokens`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `password_reset_tokens` (
  `email` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `token` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `password_reset_tokens`
--

LOCK TABLES `password_reset_tokens` WRITE;
/*!40000 ALTER TABLE `password_reset_tokens` DISABLE KEYS */;
/*!40000 ALTER TABLE `password_reset_tokens` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_adjustments`
--

DROP TABLE IF EXISTS `payroll_adjustments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_adjustments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned DEFAULT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `item_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount_cents` int NOT NULL,
  `reason` varchar(1000) COLLATE utf8mb4_unicode_ci NOT NULL,
  `case_id` bigint unsigned DEFAULT NULL,
  `approved_by` bigint unsigned NOT NULL,
  `effective_period` varchar(7) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `payroll_adjustments_run_id_index` (`run_id`),
  KEY `payroll_adjustments_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_adjustments`
--

LOCK TABLES `payroll_adjustments` WRITE;
/*!40000 ALTER TABLE `payroll_adjustments` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_adjustments` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_export_artifacts`
--

DROP TABLE IF EXISTS `payroll_export_artifacts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_export_artifacts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned NOT NULL,
  `type` varchar(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `csv_sha256` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `generated_by` bigint unsigned NOT NULL,
  `generated_at` datetime(6) NOT NULL,
  `format_version` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `currency` varchar(3) COLLATE utf8mb4_unicode_ci NOT NULL,
  `legal_hold` tinyint(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `payroll_export_artifact_identity_unique` (`run_id`,`type`,`csv_sha256`),
  KEY `payroll_export_artifact_retention_idx` (`generated_at`),
  KEY `payroll_export_artifacts_run_id_index` (`run_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_export_artifacts`
--

LOCK TABLES `payroll_export_artifacts` WRITE;
/*!40000 ALTER TABLE `payroll_export_artifacts` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_export_artifacts` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_input_snapshots`
--

DROP TABLE IF EXISTS `payroll_input_snapshots`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_input_snapshots` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `snapshot_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'INPUT',
  `snapshot_version` int unsigned NOT NULL DEFAULT '1',
  `payload_json` json NOT NULL,
  `source_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payroll_snapshot_unique` (`run_id`,`employment_id`,`snapshot_type`,`snapshot_version`),
  KEY `payroll_input_snapshots_run_id_index` (`run_id`),
  KEY `payroll_input_snapshots_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_input_snapshots`
--

LOCK TABLES `payroll_input_snapshots` WRITE;
/*!40000 ALTER TABLE `payroll_input_snapshots` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_input_snapshots` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_item_versions`
--

DROP TABLE IF EXISTS `payroll_item_versions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_item_versions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `payroll_item_id` bigint unsigned NOT NULL,
  `version` int unsigned NOT NULL,
  `name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `taxable` tinyint(1) NOT NULL DEFAULT '1',
  `insurable` tinyint(1) NOT NULL DEFAULT '1',
  `calculation` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'FIXED',
  `formula_json` json DEFAULT NULL,
  `sort_order` int unsigned NOT NULL DEFAULT '0',
  `effective_from` date NOT NULL,
  `effective_to` date NOT NULL DEFAULT '9999-12-31',
  `retired_at` datetime(6) DEFAULT NULL,
  `retire_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payroll_item_version_unique` (`payroll_item_id`,`version`),
  KEY `payroll_item_effective_idx` (`payroll_item_id`,`effective_from`),
  KEY `payroll_item_versions_payroll_item_id_index` (`payroll_item_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_item_versions`
--

LOCK TABLES `payroll_item_versions` WRITE;
/*!40000 ALTER TABLE `payroll_item_versions` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_item_versions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_items`
--

DROP TABLE IF EXISTS `payroll_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_items` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payroll_items_code_unique` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_items`
--

LOCK TABLES `payroll_items` WRITE;
/*!40000 ALTER TABLE `payroll_items` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_items` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_receipts`
--

DROP TABLE IF EXISTS `payroll_receipts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_receipts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned NOT NULL,
  `type` varchar(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `file_hash` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `external_reference` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `received_at` datetime(6) NOT NULL,
  `reconciled_at` datetime(6) DEFAULT NULL,
  `metadata_json` json DEFAULT NULL,
  `created_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `payroll_receipts_run_id_index` (`run_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_receipts`
--

LOCK TABLES `payroll_receipts` WRITE;
/*!40000 ALTER TABLE `payroll_receipts` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_receipts` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_rule_versions`
--

DROP TABLE IF EXISTS `payroll_rule_versions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_rule_versions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `scheme_item_id` bigint unsigned NOT NULL,
  `version` int unsigned NOT NULL,
  `ast_json` json NOT NULL,
  `stage` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'EARNING',
  `dependencies_json` json DEFAULT NULL,
  `rounding_mode` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'HALF_UP',
  `unit` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CENT',
  `engine_version` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PAYROLL_RULE_V1',
  `hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `created_by` bigint unsigned NOT NULL,
  `published_by` bigint unsigned DEFAULT NULL,
  `published_at` datetime(6) DEFAULT NULL,
  `retire_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime(6) NOT NULL,
  `updated_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payroll_rule_version_unique` (`scheme_item_id`,`version`),
  KEY `payroll_rule_publish_lookup` (`scheme_item_id`,`status`,`version`),
  KEY `payroll_rule_versions_scheme_item_id_index` (`scheme_item_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_rule_versions`
--

LOCK TABLES `payroll_rule_versions` WRITE;
/*!40000 ALTER TABLE `payroll_rule_versions` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_rule_versions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_run_employees`
--

DROP TABLE IF EXISTS `payroll_run_employees`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_run_employees` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `gross_cents` bigint NOT NULL DEFAULT '0',
  `taxable_cents` bigint NOT NULL DEFAULT '0',
  `deductions_cents` bigint NOT NULL DEFAULT '0',
  `net_cents` bigint NOT NULL DEFAULT '0',
  `employer_cost_cents` bigint NOT NULL DEFAULT '0',
  `employee_si_cents` bigint NOT NULL DEFAULT '0',
  `employee_hf_cents` bigint NOT NULL DEFAULT '0',
  `employer_si_cents` bigint NOT NULL DEFAULT '0',
  `employer_hf_cents` bigint NOT NULL DEFAULT '0',
  `tax_cents` bigint NOT NULL DEFAULT '0',
  `ytd_taxable_opening_cents` bigint NOT NULL DEFAULT '0',
  `ytd_tax_withheld_opening_cents` bigint NOT NULL DEFAULT '0',
  `ytd_applied` tinyint(1) NOT NULL DEFAULT '0',
  `ytd_applied_at` datetime(6) DEFAULT NULL,
  `failure_reason` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payroll_run_employee_unique` (`run_id`,`employment_id`),
  KEY `payroll_run_employees_run_id_index` (`run_id`),
  KEY `payroll_run_employees_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_run_employees`
--

LOCK TABLES `payroll_run_employees` WRITE;
/*!40000 ALTER TABLE `payroll_run_employees` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_run_employees` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_run_members`
--

DROP TABLE IF EXISTS `payroll_run_members`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_run_members` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned NOT NULL,
  `user_id` bigint unsigned NOT NULL,
  `member_role` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `assigned_by` bigint unsigned NOT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `valid_from` datetime(6) NOT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payroll_run_member_unique` (`run_id`,`user_id`,`member_role`),
  KEY `payroll_run_member_user_run_idx` (`user_id`,`run_id`),
  KEY `payroll_run_members_run_id_index` (`run_id`),
  KEY `payroll_run_members_user_id_index` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_run_members`
--

LOCK TABLES `payroll_run_members` WRITE;
/*!40000 ALTER TABLE `payroll_run_members` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_run_members` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_runs`
--

DROP TABLE IF EXISTS `payroll_runs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_runs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `scheme_id` bigint unsigned NOT NULL,
  `period` varchar(7) COLLATE utf8mb4_unicode_ci NOT NULL,
  `earning_period_start` date NOT NULL,
  `earning_period_end` date NOT NULL,
  `posting_period` varchar(7) COLLATE utf8mb4_unicode_ci NOT NULL,
  `pay_date` date NOT NULL,
  `cutoff_at` datetime(6) NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `run_type` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'REGULAR',
  `correction_of_run_id` bigint unsigned DEFAULT NULL,
  `prepared_by` bigint unsigned NOT NULL,
  `reviewed_by` bigint unsigned DEFAULT NULL,
  `approved_by` bigint unsigned DEFAULT NULL,
  `published_by` bigint unsigned DEFAULT NULL,
  `paid_by` bigint unsigned DEFAULT NULL,
  `gross_cents` bigint NOT NULL DEFAULT '0',
  `deductions_cents` bigint NOT NULL DEFAULT '0',
  `net_cents` bigint NOT NULL DEFAULT '0',
  `employer_cost_cents` bigint NOT NULL DEFAULT '0',
  `input_hash` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `rule_version` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `snapshot_version` int unsigned NOT NULL DEFAULT '1',
  `reopen_count` int unsigned NOT NULL DEFAULT '0',
  `reopen_approvals_json` json DEFAULT NULL,
  `reopened_at` datetime(6) DEFAULT NULL,
  `approval_case_id` bigint unsigned DEFAULT NULL,
  `approval_effect_status` varchar(24) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `cancellation_reason` varchar(1000) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bank_export_hash` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `tax_export_hash` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `export_generated_at` datetime(6) DEFAULT NULL,
  `calculated_at` datetime(6) DEFAULT NULL,
  `reviewed_at` datetime(6) DEFAULT NULL,
  `approved_at` datetime(6) DEFAULT NULL,
  `published_at` datetime(6) DEFAULT NULL,
  `paid_at` datetime(6) DEFAULT NULL,
  `closed_at` datetime(6) DEFAULT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  `payslip_status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'UNPUBLISHED',
  `disbursement_status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'NOT_REGISTERED',
  `disbursement_reference` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `disbursement_registered_by` bigint unsigned DEFAULT NULL,
  `disbursement_registered_at` datetime(6) DEFAULT NULL,
  `correction_baseline_run_id` bigint unsigned DEFAULT NULL,
  `correction_sequence` int unsigned NOT NULL DEFAULT '1',
  `prior_correction_ids_json` json DEFAULT NULL,
  `correction_target_net_cents` bigint DEFAULT NULL,
  `correction_baseline_net_cents` bigint DEFAULT NULL,
  `correction_delta_net_cents` bigint DEFAULT NULL,
  `correction_cumulative_net_cents` bigint DEFAULT NULL,
  `correction_status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'OPEN',
  `correction_voided_at` datetime(6) DEFAULT NULL,
  `correction_void_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `active_run_slot` varchar(191) COLLATE utf8mb4_unicode_ci GENERATED ALWAYS AS ((case when (`status` = _utf8mb4'CANCELLED') then NULL when (`run_type` = _utf8mb4'CORRECTION') then (case when (coalesce(`correction_status`,_utf8mb4'OPEN') = _utf8mb4'OPEN') then concat(_utf8mb4'CORRECTION:',coalesce(`correction_of_run_id`,0),_utf8mb4':',`period`) else NULL end) else concat(`period`,_utf8mb4':',`run_type`) end)) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payroll_runs_active_run_slot_unique` (`active_run_slot`),
  KEY `payroll_runs_scheme_id_index` (`scheme_id`),
  KEY `payroll_runs_correction_of_run_id_index` (`correction_of_run_id`),
  KEY `payroll_runs_input_hash_index` (`input_hash`),
  KEY `payroll_runs_correction_baseline_run_id_index` (`correction_baseline_run_id`),
  KEY `payroll_correction_period_lookup` (`correction_of_run_id`,`period`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_runs`
--

LOCK TABLES `payroll_runs` WRITE;
/*!40000 ALTER TABLE `payroll_runs` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_runs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_scheme_items`
--

DROP TABLE IF EXISTS `payroll_scheme_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_scheme_items` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `scheme_id` bigint unsigned NOT NULL,
  `payroll_item_id` bigint unsigned DEFAULT NULL,
  `item_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `label` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `category` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `calculation` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'FIXED',
  `amount_cents` int NOT NULL DEFAULT '0',
  `rate_scaled` bigint DEFAULT NULL,
  `basis` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'BASE_SALARY',
  `sort_order` int unsigned NOT NULL DEFAULT '0',
  `taxable` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  `formula_json` json DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payroll_scheme_item_code_unique` (`scheme_id`,`item_code`),
  KEY `payroll_scheme_items_scheme_id_index` (`scheme_id`),
  KEY `payroll_scheme_items_payroll_item_id_index` (`payroll_item_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_scheme_items`
--

LOCK TABLES `payroll_scheme_items` WRITE;
/*!40000 ALTER TABLE `payroll_scheme_items` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_scheme_items` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_schemes`
--

DROP TABLE IF EXISTS `payroll_schemes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_schemes` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `frequency` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MONTHLY',
  `currency` varchar(3) COLLATE utf8mb4_unicode_ci NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `valid_from` date NOT NULL,
  `valid_to` date NOT NULL DEFAULT '9999-12-31',
  `proration_divisor` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ANNUAL_DAYS_365',
  `rounding_mode` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'HALF_UP',
  `overtime_multiplier` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '1.500000',
  `allow_negative_net` tinyint(1) NOT NULL DEFAULT '0',
  `base_salary_cents` bigint NOT NULL DEFAULT '0',
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payroll_schemes_code_version_unique` (`code`,`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_schemes`
--

LOCK TABLES `payroll_schemes` WRITE;
/*!40000 ALTER TABLE `payroll_schemes` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_schemes` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_ytd`
--

DROP TABLE IF EXISTS `payroll_ytd`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_ytd` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `tax_year` smallint unsigned NOT NULL,
  `taxable_income_cents` bigint NOT NULL DEFAULT '0',
  `tax_withheld_cents` bigint NOT NULL DEFAULT '0',
  `social_insurance_cents` bigint NOT NULL DEFAULT '0',
  `housing_fund_cents` bigint NOT NULL DEFAULT '0',
  `gross_cents` bigint NOT NULL DEFAULT '0',
  `net_cents` bigint NOT NULL DEFAULT '0',
  `carry_forward_cents` bigint NOT NULL DEFAULT '0',
  `last_run_id` bigint unsigned DEFAULT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PAYROLL',
  `source_id` bigint unsigned DEFAULT NULL,
  `updated_at` datetime(6) DEFAULT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payroll_ytd_employment_id_tax_year_unique` (`employment_id`,`tax_year`),
  KEY `payroll_ytd_employment_id_index` (`employment_id`)
) ENGINE=InnoDB AUTO_INCREMENT=13 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_ytd`
--

LOCK TABLES `payroll_ytd` WRITE;
/*!40000 ALTER TABLE `payroll_ytd` DISABLE KEYS */;
INSERT INTO `payroll_ytd` VALUES (1,1001,2026,1200000,50000,64000,32000,1200000,1054000,0,NULL,'MIGRATION',1,'2026-12-30 22:55:23.000000',NULL),(2,1002,2026,900000,30000,54000,27000,900000,789000,0,NULL,'MIGRATION',2,'2026-12-30 22:55:23.000000',NULL),(3,1003,2026,950000,32000,57000,28500,950000,832500,0,NULL,'MIGRATION',3,'2026-12-30 22:55:23.000000',NULL),(4,1004,2026,1100000,45000,66000,33000,1100000,956000,0,NULL,'MIGRATION',4,'2026-12-30 22:55:23.000000',NULL),(5,1005,2026,850000,27000,51000,25500,850000,746500,0,NULL,'MIGRATION',5,'2026-12-30 22:55:23.000000',NULL),(6,1006,2026,700000,18000,42000,21000,700000,619000,0,NULL,'MIGRATION',6,'2026-12-30 22:55:24.000000',NULL),(7,1007,2026,720000,19000,43200,21600,720000,636200,0,NULL,'MIGRATION',7,'2026-12-30 22:55:24.000000',NULL),(8,1008,2026,740000,20000,44400,22200,740000,653400,0,NULL,'MIGRATION',8,'2026-12-30 22:55:24.000000',NULL),(9,1009,2026,760000,21000,45600,22800,760000,670600,0,NULL,'MIGRATION',9,'2026-12-30 22:55:24.000000',NULL),(10,1010,2026,780000,22000,46800,23400,780000,687800,0,NULL,'MIGRATION',10,'2026-12-30 22:55:24.000000',NULL),(11,1011,2026,800000,23000,48000,24000,800000,705000,0,NULL,'MIGRATION',11,'2026-12-30 22:55:24.000000',NULL),(12,1012,2026,600000,15000,36000,18000,600000,531000,0,NULL,'MIGRATION',12,'2026-12-30 22:55:24.000000',NULL);
/*!40000 ALTER TABLE `payroll_ytd` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payroll_ytd_ledger_entries`
--

DROP TABLE IF EXISTS `payroll_ytd_ledger_entries`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payroll_ytd_ledger_entries` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `tax_year` smallint unsigned NOT NULL,
  `source_run_id` bigint unsigned NOT NULL,
  `source_employee_id` bigint unsigned NOT NULL,
  `source_type` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `entry_type` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PUBLISH',
  `taxable_income_cents` bigint NOT NULL DEFAULT '0',
  `tax_withheld_cents` bigint NOT NULL DEFAULT '0',
  `social_insurance_cents` bigint NOT NULL DEFAULT '0',
  `housing_fund_cents` bigint NOT NULL DEFAULT '0',
  `gross_cents` bigint NOT NULL DEFAULT '0',
  `net_cents` bigint NOT NULL DEFAULT '0',
  `carry_forward_cents` bigint NOT NULL DEFAULT '0',
  `source_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payroll_ytd_ledger_source_unique` (`source_run_id`,`employment_id`,`entry_type`),
  KEY `payroll_ytd_ledger_entries_employment_id_index` (`employment_id`),
  KEY `payroll_ytd_ledger_entries_tax_year_index` (`tax_year`),
  KEY `payroll_ytd_ledger_entries_source_run_id_index` (`source_run_id`),
  KEY `payroll_ytd_ledger_entries_source_employee_id_index` (`source_employee_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payroll_ytd_ledger_entries`
--

LOCK TABLES `payroll_ytd_ledger_entries` WRITE;
/*!40000 ALTER TABLE `payroll_ytd_ledger_entries` DISABLE KEYS */;
/*!40000 ALTER TABLE `payroll_ytd_ledger_entries` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payslip_lines`
--

DROP TABLE IF EXISTS `payslip_lines`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payslip_lines` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `payslip_id` bigint unsigned NOT NULL,
  `item_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `category` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `quantity_scaled` bigint NOT NULL DEFAULT '0',
  `unit` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MONTH',
  `rate_scaled` bigint NOT NULL DEFAULT '0',
  `amount_cents` bigint NOT NULL,
  `taxable` tinyint(1) NOT NULL DEFAULT '1',
  `source_type` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_id` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sort_order` int unsigned NOT NULL DEFAULT '0',
  `created_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `payslip_line_order_idx` (`payslip_id`,`sort_order`),
  KEY `payslip_lines_payslip_id_index` (`payslip_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payslip_lines`
--

LOCK TABLES `payslip_lines` WRITE;
/*!40000 ALTER TABLE `payslip_lines` DISABLE KEYS */;
/*!40000 ALTER TABLE `payslip_lines` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `payslips`
--

DROP TABLE IF EXISTS `payslips`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payslips` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `gross_cents` bigint NOT NULL DEFAULT '0',
  `deductions_cents` bigint NOT NULL DEFAULT '0',
  `net_cents` bigint NOT NULL DEFAULT '0',
  `employer_cost_cents` bigint NOT NULL DEFAULT '0',
  `published_at` datetime(6) DEFAULT NULL,
  `pdf_file_id` bigint unsigned DEFAULT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payslip_run_employee_unique` (`run_id`,`employment_id`),
  KEY `payslips_run_id_index` (`run_id`),
  KEY `payslips_employment_id_index` (`employment_id`),
  KEY `payslips_published_at_index` (`published_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payslips`
--

LOCK TABLES `payslips` WRITE;
/*!40000 ALTER TABLE `payslips` DISABLE KEYS */;
/*!40000 ALTER TABLE `payslips` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `people_onboarding_drafts`
--

DROP TABLE IF EXISTS `people_onboarding_drafts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `people_onboarding_drafts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employee_no` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `idempotency_key` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `case_id` bigint unsigned DEFAULT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `payload_ciphertext` longtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_by` bigint unsigned NOT NULL,
  `consumed_at` datetime(6) DEFAULT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  `pending_employee_no` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `people_onboarding_drafts_idempotency_key_unique` (`idempotency_key`),
  UNIQUE KEY `people_onboarding_drafts_case_id_unique` (`case_id`),
  UNIQUE KEY `people_onboarding_drafts_pending_employee_no_unique` (`pending_employee_no`),
  KEY `people_onboarding_drafts_employee_no_index` (`employee_no`),
  KEY `people_onboarding_drafts_status_index` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `people_onboarding_drafts`
--

LOCK TABLES `people_onboarding_drafts` WRITE;
/*!40000 ALTER TABLE `people_onboarding_drafts` DISABLE KEYS */;
/*!40000 ALTER TABLE `people_onboarding_drafts` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `performance_appeals`
--

DROP TABLE IF EXISTS `performance_appeals`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `performance_appeals` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `review_id` bigint unsigned NOT NULL,
  `case_id` bigint unsigned NOT NULL,
  `reason` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'OPEN',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `performance_appeals_case_id_unique` (`case_id`),
  UNIQUE KEY `performance_appeals_review_id_unique` (`review_id`),
  KEY `performance_appeals_review_id_index` (`review_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `performance_appeals`
--

LOCK TABLES `performance_appeals` WRITE;
/*!40000 ALTER TABLE `performance_appeals` DISABLE KEYS */;
/*!40000 ALTER TABLE `performance_appeals` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `performance_bonus_mappings`
--

DROP TABLE IF EXISTS `performance_bonus_mappings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `performance_bonus_mappings` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `performance_snapshot_id` bigint unsigned NOT NULL,
  `cycle_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `payroll_item_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `period` varchar(7) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount_cents` bigint NOT NULL,
  `mapping_version` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'V1',
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `approved_by` bigint unsigned DEFAULT NULL,
  `approved_at` datetime(6) DEFAULT NULL,
  `source_revision` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime(6) NOT NULL,
  `updated_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `performance_bonus_mapping_version_unique` (`performance_snapshot_id`,`period`,`mapping_version`),
  KEY `performance_bonus_payroll_input_idx` (`employment_id`,`period`,`status`),
  KEY `performance_bonus_mappings_performance_snapshot_id_index` (`performance_snapshot_id`),
  KEY `performance_bonus_mappings_cycle_id_index` (`cycle_id`),
  KEY `performance_bonus_mappings_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `performance_bonus_mappings`
--

LOCK TABLES `performance_bonus_mappings` WRITE;
/*!40000 ALTER TABLE `performance_bonus_mappings` DISABLE KEYS */;
/*!40000 ALTER TABLE `performance_bonus_mappings` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `performance_calibrations`
--

DROP TABLE IF EXISTS `performance_calibrations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `performance_calibrations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `cycle_id` bigint unsigned NOT NULL,
  `review_id` bigint unsigned NOT NULL,
  `previous_rating` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `calibrated_rating` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `reason` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `calibrated_by` bigint unsigned NOT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `performance_calibrations_cycle_id_index` (`cycle_id`),
  KEY `performance_calibrations_review_id_index` (`review_id`),
  KEY `performance_calibrations_calibrated_by_index` (`calibrated_by`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `performance_calibrations`
--

LOCK TABLES `performance_calibrations` WRITE;
/*!40000 ALTER TABLE `performance_calibrations` DISABLE KEYS */;
/*!40000 ALTER TABLE `performance_calibrations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `performance_cycles`
--

DROP TABLE IF EXISTS `performance_cycles`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `performance_cycles` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `period_from` date NOT NULL,
  `period_to` date NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `published_at` datetime(6) DEFAULT NULL,
  `published_by` bigint unsigned DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `performance_cycles_name_unique` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `performance_cycles`
--

LOCK TABLES `performance_cycles` WRITE;
/*!40000 ALTER TABLE `performance_cycles` DISABLE KEYS */;
/*!40000 ALTER TABLE `performance_cycles` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `performance_feedback`
--

DROP TABLE IF EXISTS `performance_feedback`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `performance_feedback` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `cycle_id` bigint unsigned NOT NULL,
  `review_id` bigint unsigned DEFAULT NULL,
  `from_employment_id` bigint unsigned NOT NULL,
  `to_employment_id` bigint unsigned NOT NULL,
  `feedback_type` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `rating` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `comments` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `anonymous` tinyint(1) NOT NULL DEFAULT '0',
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'RECORDED',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `performance_feedback_cycle_id_index` (`cycle_id`),
  KEY `performance_feedback_review_id_index` (`review_id`),
  KEY `performance_feedback_from_employment_id_index` (`from_employment_id`),
  KEY `performance_feedback_to_employment_id_index` (`to_employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `performance_feedback`
--

LOCK TABLES `performance_feedback` WRITE;
/*!40000 ALTER TABLE `performance_feedback` DISABLE KEYS */;
/*!40000 ALTER TABLE `performance_feedback` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `performance_goals`
--

DROP TABLE IF EXISTS `performance_goals`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `performance_goals` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `cycle_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `indicator_id` bigint unsigned DEFAULT NULL,
  `title` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,
  `target_value` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `weight` smallint unsigned NOT NULL DEFAULT '0',
  `due_on` date DEFAULT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `performance_goals_cycle_id_index` (`cycle_id`),
  KEY `performance_goals_employment_id_index` (`employment_id`),
  KEY `performance_goals_indicator_id_index` (`indicator_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `performance_goals`
--

LOCK TABLES `performance_goals` WRITE;
/*!40000 ALTER TABLE `performance_goals` DISABLE KEYS */;
/*!40000 ALTER TABLE `performance_goals` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `performance_indicators`
--

DROP TABLE IF EXISTS `performance_indicators`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `performance_indicators` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `category` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `data_source` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `description` text COLLATE utf8mb4_unicode_ci,
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `performance_indicators_code_unique` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `performance_indicators`
--

LOCK TABLES `performance_indicators` WRITE;
/*!40000 ALTER TABLE `performance_indicators` DISABLE KEYS */;
/*!40000 ALTER TABLE `performance_indicators` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `performance_result_snapshots`
--

DROP TABLE IF EXISTS `performance_result_snapshots`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `performance_result_snapshots` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `cycle_id` bigint unsigned NOT NULL,
  `review_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `self_rating` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `manager_rating` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `calibrated_rating` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `final_rating` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `published_at` datetime(6) NOT NULL,
  `published_by` bigint unsigned NOT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  `score_scaled` int DEFAULT NULL,
  `grade` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `source_revision` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `performance_result_snapshot_unique` (`cycle_id`,`review_id`),
  KEY `performance_result_snapshots_cycle_id_index` (`cycle_id`),
  KEY `performance_result_snapshots_review_id_index` (`review_id`),
  KEY `performance_result_snapshots_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `performance_result_snapshots`
--

LOCK TABLES `performance_result_snapshots` WRITE;
/*!40000 ALTER TABLE `performance_result_snapshots` DISABLE KEYS */;
/*!40000 ALTER TABLE `performance_result_snapshots` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `performance_reviews`
--

DROP TABLE IF EXISTS `performance_reviews`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `performance_reviews` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `cycle_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `manager_employment_id` bigint unsigned DEFAULT NULL,
  `goals_text` text COLLATE utf8mb4_unicode_ci,
  `self_assessment` text COLLATE utf8mb4_unicode_ci,
  `manager_assessment` text COLLATE utf8mb4_unicode_ci,
  `self_rating` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `manager_rating` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `calibrated_rating` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `submitted_at` timestamp NULL DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `performance_reviews_cycle_id_employment_id_unique` (`cycle_id`,`employment_id`),
  KEY `performance_reviews_cycle_id_index` (`cycle_id`),
  KEY `performance_reviews_employment_id_index` (`employment_id`),
  KEY `performance_reviews_manager_employment_id_index` (`manager_employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `performance_reviews`
--

LOCK TABLES `performance_reviews` WRITE;
/*!40000 ALTER TABLE `performance_reviews` DISABLE KEYS */;
/*!40000 ALTER TABLE `performance_reviews` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `performance_templates`
--

DROP TABLE IF EXISTS `performance_templates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `performance_templates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sections_json` json NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `performance_templates_code_version_unique` (`code`,`version`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `performance_templates`
--

LOCK TABLES `performance_templates` WRITE;
/*!40000 ALTER TABLE `performance_templates` DISABLE KEYS */;
INSERT INTO `performance_templates` VALUES (1,'DEMO-ANNUAL','年度绩效评估','[{\"key\": \"goals\", \"title\": \"工作目标\", \"weight\": 70}, {\"key\": \"self_assessment\", \"title\": \"员工自评\", \"weight\": 10}, {\"key\": \"manager_assessment\", \"title\": \"主管评估\", \"weight\": 20}]',1,'2026-12-30 22:55:17.000000','2026-12-30 22:55:17','2026-12-30 22:55:17');
/*!40000 ALTER TABLE `performance_templates` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `persons`
--

DROP TABLE IF EXISTS `persons`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `persons` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `legal_name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `preferred_name` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `id_type` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `id_number_ciphertext` text COLLATE utf8mb4_unicode_ci,
  `id_number_hash` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `birth_date` date DEFAULT NULL,
  `gender` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `nationality` varchar(2) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mobile_ciphertext` text COLLATE utf8mb4_unicode_ci,
  `email` varchar(254) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  `updated_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `persons_id_type_id_number_hash_unique` (`id_type`,`id_number_hash`)
) ENGINE=InnoDB AUTO_INCREMENT=19 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `persons`
--

LOCK TABLES `persons` WRITE;
/*!40000 ALTER TABLE `persons` DISABLE KEYS */;
INSERT INTO `persons` VALUES (1,'张伟',NULL,'DEMO','eyJpdiI6ImxiWHlnc2JRMVd1MXQwNEhNZnpHUVE9PSIsInZhbHVlIjoicXVqeWVUOU03Y0t3UWV4c0doWkxKUHVibVZLV0t6VkljbmNJd3k4cngrYz0iLCJtYWMiOiIyYzgzNDEwMjI1ZWEyNGRmYmNlMTllOTg1MTg4ZDllYWM1YmEzZjUwMjBlYmY4NGRhMTMwYTliMDA3MmViMmVhIiwidGFnIjoiIn0=','f05c738888afee792f695f04540c5a0d6847dc9d862da0410d6eca4dca6f1b84','1990-01-01','UNDISCLOSED','CN','eyJpdiI6ImNVMXN4UkdtNWRleWtrV21nelhBNmc9PSIsInZhbHVlIjoiYlRQSDJ6TEw0Z1YrNktMbGtjKzRJdz09IiwibWFjIjoiZGQ4ZDU1MjkwM2IyMTA4YzM2ZjljNzA0ZjIyYTE0MDAyMDcwMDE4Y2YzNzFkMGQyZTMxYjExZmRiZTg0OTkwMSIsInRhZyI6IiJ9','demo-manager@example.test','2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(2,'李娜',NULL,'DEMO','eyJpdiI6IkxnTDlPKzYvR3lubXNGOUdHNTc1L0E9PSIsInZhbHVlIjoiRmZkRTFMSlJxRGw2Q3pDenlmY0dNMDZDemczWm9jWVRtVGlocU5INWk5MD0iLCJtYWMiOiIwZTQ0NDkwZjdkYjc0MWU2OTMyOGQ4OWQ5NWNiYTAzZTAxZGY5ODMxYThkZjA2NTRmYmIwMmJmZmJmMDg5ZDQxIiwidGFnIjoiIn0=','5098a40d27bce6d8a9992de03df606784a67699e19d62ed905486c4b1369166c','1990-01-01','UNDISCLOSED','CN','eyJpdiI6IjJLRmJLcnhzRFdMUDlOWnJFTVBhNlE9PSIsInZhbHVlIjoiVW5GemxVUEM2Yis3djdjYTAraWNZUT09IiwibWFjIjoiZTVhNzMyYjg3OGUzMjdiNTlmOGU2NjhlOTQzMmE4YmE4NjczN2UwMmRlZmRiOTJiZDUzMGM2ODYwM2VlZTUwNSIsInRhZyI6IiJ9','demo-employee@example.test','2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(3,'王强',NULL,'DEMO','eyJpdiI6ImZIT3d6dDJCQk1INFJxNkN5d0NXamc9PSIsInZhbHVlIjoiVHE3anJlOUxjMWpuRVY0YldUMTIxZjZTeU1Db0U2cmVVeUMveXdBQWNvQT0iLCJtYWMiOiI3NTMzMWIxYjE3NjM2MDhhNzU0YzM3YmMzMTExNzQxZmMyOTEyMWEzY2E0Y2JiZThmMmUzNGExYzc4Njg5ZTgxIiwidGFnIjoiIn0=','dfedbccfe489daaa47d9ba18e9f9fec795f10b189ba132b7bba1831cfe9ddfbf','1990-01-01','UNDISCLOSED','CN','eyJpdiI6InBhNUpMOTJuVEtqVy9JcUVRb2Y2WlE9PSIsInZhbHVlIjoiRkVsK2pFZ29JZUp2TUhzZ0wxc1AxQT09IiwibWFjIjoiODQxNmYxMmYzODA2MzFjYWYzM2IyMDFmNjI0ZGEyODNiZDljMDU0OTYzMzQ5ZTY3MTAyMjcwNTJiMTI4NWQ5MyIsInRhZyI6IiJ9','demo-second@example.test','2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(4,'赵敏',NULL,'DEMO','eyJpdiI6IlY3eVhPeWNwU1k0ZzA5Q0VtR2tDYkE9PSIsInZhbHVlIjoiRXN4L0J2aXAxMUlsMzFpNUtaM2M3blB2UzIzaG15S3RjTzRQYWFTY2VmZz0iLCJtYWMiOiJjZTM3YzZhMzJmZTFjMjEzZDQyNWRhMjlhNTc2MzFlMzIwMjQ3ODc0MDdhMzMzNWIwNDhhZDliMzc3NmM3OGE2IiwidGFnIjoiIn0=','cef78a15f0e04ecf54d78757381512fa16dfb0030477a1763dd3965e97dfecf3','1990-01-01','UNDISCLOSED','CN','eyJpdiI6IjVYLzVNd1pQVFJSQWZYTFJ0bFN5Y2c9PSIsInZhbHVlIjoia2I1MGhBcTl0T000N3VNNHNGc3J4UT09IiwibWFjIjoiM2Y0YmVhMDRlYjRmMWJiZjAyNDdjOTk4ZWI0M2IxMzI4ZGI1ODlhYzdhMTVhMmY4M2E4ZTAzYzdhZDQwNGNkOCIsInRhZyI6IiJ9','demo-transfer@example.test','2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(5,'陈静',NULL,'DEMO','eyJpdiI6IjlOekV5RGlIV3pVQTBCdUUwY0hhaVE9PSIsInZhbHVlIjoiZDl2dVBTTitxWnZ0Nzl2dVBxcG0yUlQraUlRZU1jcmcyTXJ6VlpyWFI0QT0iLCJtYWMiOiI5YjVlYTcyYmNiZTdkN2NjMjYzNDEyZWIzNjljZDg3ZDgzZWZlYTQyZGRkNjgxZGEzZDhkNmY3NDYwNmRlODZlIiwidGFnIjoiIn0=','55ecdec495f1d7854858dea33e1bffc6c029049169fe0db2f42d3515b6f637be','1990-01-01','UNDISCLOSED','CN','eyJpdiI6IjQxb1Q5dUFWQTRZd0szWENBRlhNanc9PSIsInZhbHVlIjoiWWFmbHdPY3V4SzJjckRRUDUwdExMUT09IiwibWFjIjoiYzcxOGUyZTAxMmUwODZkMTUyMGNkODI0Yzg3MjJhYTFlMWE1MzA4ZjMzZWE5ZTkxYzZjZGViNTBiY2FhYTM1OCIsInRhZyI6IiJ9','demo-hr@example.test','2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(6,'刘洋',NULL,'DEMO','eyJpdiI6Imx5VGRQY3cxNnBuMVZ1SEdBME5md1E9PSIsInZhbHVlIjoicmlnRjEwRGt3djZqeGpqeHlJTVZwL2RGcXd6TTVBNXFDTEQzcGY4bVBLST0iLCJtYWMiOiI2OTY1NDJhNWUwNTZlMjMzMjFiMDg4MmI2NGM0M2UxZTgzODc5NjkyNGJkNzA5ZGUxZTNhYTAzM2Q4OGUyMGYzIiwidGFnIjoiIn0=','af2b099b729c95219a1fea63ba18060e389d5e34beab05896f86cff6d6ebfc62','1990-01-01','UNDISCLOSED','CN','eyJpdiI6Iko0RUtmcERjVjNaMnFML0Nlb3J6eVE9PSIsInZhbHVlIjoidG9wd2VUUlJKUjgvSXR3VmZhU1BJZz09IiwibWFjIjoiNmJlNWUwOTlkM2VjYjcyMTc4OGFkMjU2ZjVkNjgyNTBlMzlmZjk5ODU3ZjA4MTEwMjI0YjAzMDc3MzhkZDk2ZiIsInRhZyI6IiJ9','demo-admin@example.test','2026-12-30 22:55:15.000000','2026-12-30 22:55:15.000000'),(7,'孙建国',NULL,'NATIONAL_ID','eyJpdiI6IjcwZytsMXN3NUowTVJTMUxrYzZydEE9PSIsInZhbHVlIjoiWXBFODJRQ1dlRUJJQ2plclVQUlREUT09IiwibWFjIjoiMDBjN2FhMWQ0Y2VlNDIwNTFhZTk1ZGFjNzc5ZTQzNzhhNjhlNjUwN2M4NjNjYWM5NThjYTg2MDI4Yzk1YjM0ZSIsInRhZyI6IiJ9','07b048415053ad92d86b9ed5fc136c5ca0cf75fea206f19d740748f70883fc4b','1985-01-15',NULL,NULL,NULL,NULL,'2026-12-30 22:55:22.000000','2026-12-30 22:55:22.000000'),(8,'周晓梅',NULL,'NATIONAL_ID','eyJpdiI6Im5laTFTZHM4RVBPWlpQZWN6dFRqdGc9PSIsInZhbHVlIjoiOEVRRndrT1p2cWVlVk84djNsVHR5dz09IiwibWFjIjoiZjU5MTVkZjI0MTM0MGFlNDEyNmNhYmU0YjYxYzA4NWE5Y2Y0YTM5NTIzNDUyYWIzYzcyYmUxNzZmZDMyMjRiMyIsInRhZyI6IiJ9','90383fb9f4ca56254dea1e1a6fdb77db063c508b4ecebbdd2fb26a4be30a909a','1988-02-20',NULL,NULL,NULL,NULL,'2026-12-30 22:55:22.000000','2026-12-30 22:55:22.000000'),(9,'陈志强',NULL,'NATIONAL_ID','eyJpdiI6IndJenhBeXkvS1ZNblFIUzhjcUpzT0E9PSIsInZhbHVlIjoiMDRkaEJwT2liVDM4bFVod0E0WXEyQT09IiwibWFjIjoiZWUxYzFhZGNhMGI2OGI1YzFiNWZkZTcwMzM5ZTc3NjgxMjI0M2U1Y2NhZTE0ODIyZGFiYzQzMDVkNjRkM2ZjYiIsInRhZyI6IiJ9','5e3c09474d4975a336ece86325f59000e36ae320a1fb05baacd1bbe24231720e','1987-03-10',NULL,NULL,NULL,NULL,'2026-12-30 22:55:22.000000','2026-12-30 22:55:22.000000'),(10,'刘雅婷',NULL,'NATIONAL_ID','eyJpdiI6Ik1kN1Q2K3RUOUQzWkZvVXVaSWNZYXc9PSIsInZhbHVlIjoiYkZ3cDgwckZTeE1iNzhvT1pvQ21pQT09IiwibWFjIjoiZDM3MjMyYzdiMjhmYmY3NjFmODI2MjQ3ZjdjZWMyMmZiNGIwMGJkMjdiMzE5ZjJiNTMzNTdkZTAxODYzZjdhZCIsInRhZyI6IiJ9','7b707bcd7a7bb17da6e97979c1081dfab22da1975f80af7107d3420f7a690624','1986-04-05',NULL,NULL,NULL,NULL,'2026-12-30 22:55:22.000000','2026-12-30 22:55:22.000000'),(11,'杨磊',NULL,'NATIONAL_ID','eyJpdiI6IkpVWWFJS2xWT2hGV0lqWjdLZDFEbFE9PSIsInZhbHVlIjoiRjZiRWQ3S2orcjBab3lKdXRnQWt1UT09IiwibWFjIjoiZTNiNGRlMjM3ZDU3ZmY1OTkzMDZlM2NmOGI4NDk1ODQ2ZWUwZjdmNzM3MDg5YzU1NzJlNDBkZjU3OGJmYjY2NSIsInRhZyI6IiJ9','23122a7d5c827f8afaba17d668c27e586ae2496d11a3adca0aca408d17292258','1990-05-12',NULL,NULL,NULL,NULL,'2026-12-30 22:55:22.000000','2026-12-30 22:55:22.000000'),(12,'黄丽',NULL,'NATIONAL_ID','eyJpdiI6IkNla3dtNVp1WXFvLzByNTAvTVBnQ3c9PSIsInZhbHVlIjoiM0ZTZ1hRYWlwdUZpMUE4aUJRT3lmZz09IiwibWFjIjoiZWY0ODI5NDg1Njc2ZDFiNjgwNmRiNTE1ZTI3YWQ1MjNjNGU4OGI1NThlYWY5YmI3NWY1ZDBkNDg1N2FhMTFiMiIsInRhZyI6IiJ9','0966715d34f516d3dafb37dedb6b7173238ec16693276b485b23f69effe82c0c','1992-06-18',NULL,NULL,NULL,NULL,'2026-12-30 22:55:22.000000','2026-12-30 22:55:22.000000'),(13,'吴昊',NULL,'NATIONAL_ID','eyJpdiI6InYxS0xsZEk1UjlEWktaNXgxQ3lqNGc9PSIsInZhbHVlIjoidTRuc1pxdnpQSFkwZ3IvbE1qUWR3dz09IiwibWFjIjoiYjRjZThlNGI4MTMyZTZkYTUzMmQ2MjliYTk4MmVmNGJiYTBmZDBkNWNjZWU2NGQ2NzNkYzk0MDUyZDY0MzlmNSIsInRhZyI6IiJ9','0b0ff73c8f9a01e9a8e7c3a522c8247a90404fec55162ba02a78683bec1c18bd','1993-07-22',NULL,NULL,NULL,NULL,'2026-12-30 22:55:22.000000','2026-12-30 22:55:22.000000'),(14,'徐静',NULL,'NATIONAL_ID','eyJpdiI6IlFhNFN5QXpGdkticHhsWkRyQjJQREE9PSIsInZhbHVlIjoiaFJHS2VLcTdNNFcvaGtkWGF2anZCUT09IiwibWFjIjoiODZlY2I1YjlmMDRkOTFlNzhlNjNhYjk4NjMyYWI3NDhhZTg5MWNjZmNmYTkzNDUwYTAzMDc1Yjk3Mjk3MDgxNSIsInRhZyI6IiJ9','ec3a1bc719ce3c0ca49dd4c7ea251d9f4fdd7ec085989f319465cc522431b7b9','1991-08-30',NULL,NULL,NULL,NULL,'2026-12-30 22:55:22.000000','2026-12-30 22:55:22.000000'),(15,'马超',NULL,'NATIONAL_ID','eyJpdiI6IkhHWFpWU29IdVk1V200UURmQW1vWWc9PSIsInZhbHVlIjoiODN0enJKQmZXVDBzTytwaDZZSXZwQT09IiwibWFjIjoiNDE1M2M2MTllYWI2YWE0MTQ4ZWFlNmYzMDIwZWY2ZTQ3YzE0NjhiMzkzMGEyMmU1M2UwY2NjOTk1M2QwMWFjYiIsInRhZyI6IiJ9','fd64e84ad65547105c14b250e0b14425ed1f09f6e93891383f9fc5a8283d36e9','1994-09-14',NULL,NULL,NULL,NULL,'2026-12-30 22:55:22.000000','2026-12-30 22:55:22.000000'),(16,'朱琳',NULL,'NATIONAL_ID','eyJpdiI6InRYY29vK1h6dm11amlpOWF0S2QyOEE9PSIsInZhbHVlIjoiODdQVnE1azJRNklzV2dGanI4NTBhZz09IiwibWFjIjoiNjExOTY1YTk2MTk2ZDk2MDAwOTlmYTU3MWQ0NmI1MmE2MmY1MTFlYjM2NmFlYzdmMWFmZWRhMWZkNDQ5M2RmNyIsInRhZyI6IiJ9','1247cac5342126c1a813248593162fe73181a69380560bca3a6f273f2b9fd40a','1995-10-09',NULL,NULL,NULL,NULL,'2026-12-30 22:55:22.000000','2026-12-30 22:55:22.000000'),(17,'胡军',NULL,'NATIONAL_ID','eyJpdiI6IjYwZU8wTG5HU0FzZXBad0szQnMvVkE9PSIsInZhbHVlIjoiUStpUHlGRDdIQ2ZPZitRd096R0EvUT09IiwibWFjIjoiNGQxZWQ1ODllYmVhZjEzZDEzNGU4OTNkMjhhNzFmMWI4MmEwODAwZmIzMzRjYjI0MjI3OWE3MGEyZmQ3MzQyNSIsInRhZyI6IiJ9','ed34304666899996dfb2b78fd311e7c83bf3b48239bcd962e071560c7f52aa4a','1996-11-25',NULL,NULL,NULL,NULL,'2026-12-30 22:55:22.000000','2026-12-30 22:55:22.000000'),(18,'郭欣',NULL,'NATIONAL_ID','eyJpdiI6Imh3WDQyaGtDTVBnK0Q4aUgvR1BOcHc9PSIsInZhbHVlIjoidjQxU0xjL2J5cUNxN0Fjby9HTUczUT09IiwibWFjIjoiOGIyODkxNGNmN2M4YmQ4OTg0NzQzN2Q2ODQzMzBlODQwMGExOGE4OGRkODQ3NTMyNzYzMzY5MWRmNjFhYjQ0NyIsInRhZyI6IiJ9','66f62b34e53b7e74f0b7706379433be17aeec8b8768f93b3c4130c96608c1e31','1999-12-03',NULL,NULL,NULL,NULL,'2026-12-30 22:55:22.000000','2026-12-30 22:55:22.000000');
/*!40000 ALTER TABLE `persons` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `platform_installation_states`
--

DROP TABLE IF EXISTS `platform_installation_states`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `platform_installation_states` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `instance_key` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `admin_username` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `admin_user_id` bigint unsigned DEFAULT NULL,
  `application_version` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `catalog_hash` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `last_error` text COLLATE utf8mb4_unicode_ci,
  `started_at` datetime(6) DEFAULT NULL,
  `completed_at` datetime(6) DEFAULT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `platform_installation_states_instance_key_unique` (`instance_key`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `platform_installation_states`
--

LOCK TABLES `platform_installation_states` WRITE;
/*!40000 ALTER TABLE `platform_installation_states` DISABLE KEYS */;
INSERT INTO `platform_installation_states` VALUES (1,'primary','COMPLETED','demo.admin',1,'1.0.0','6d444ffad1f950b997debb0f47712a576c2eeab1e8f824810decc40979cc0677',NULL,'2026-12-30 22:54:48.000000','2026-12-30 22:54:50.000000','2026-12-30 22:54:48.000000','2026-12-30 22:54:50.000000');
/*!40000 ALTER TABLE `platform_installation_states` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `position_grades`
--

DROP TABLE IF EXISTS `position_grades`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `position_grades` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `level` smallint unsigned NOT NULL,
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` datetime(6) DEFAULT NULL,
  `updated_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `position_grades_code_unique` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `position_grades`
--

LOCK TABLES `position_grades` WRITE;
/*!40000 ALTER TABLE `position_grades` DISABLE KEYS */;
/*!40000 ALTER TABLE `position_grades` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `position_qualifications`
--

DROP TABLE IF EXISTS `position_qualifications`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `position_qualifications` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `position_id` bigint unsigned NOT NULL,
  `version` int unsigned NOT NULL,
  `requirements_json` json NOT NULL,
  `effective_from` date NOT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  `updated_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `position_qualifications_position_id_version_unique` (`position_id`,`version`),
  KEY `position_qualifications_position_id_index` (`position_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `position_qualifications`
--

LOCK TABLES `position_qualifications` WRITE;
/*!40000 ALTER TABLE `position_qualifications` DISABLE KEYS */;
/*!40000 ALTER TABLE `position_qualifications` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `positions`
--

DROP TABLE IF EXISTS `positions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `positions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `org_unit_id` bigint unsigned DEFAULT NULL,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `grade` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `headcount_limit` int unsigned DEFAULT NULL,
  `valid_from` date NOT NULL,
  `valid_to` date NOT NULL DEFAULT '9999-12-31',
  `recorded_at` datetime(6) NOT NULL,
  `superseded_at` datetime(6) DEFAULT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MANUAL',
  `source_id` bigint unsigned DEFAULT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  `updated_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `positions_code_unique` (`code`),
  KEY `positions_org_unit_id_index` (`org_unit_id`),
  CONSTRAINT `positions_valid_range_check` CHECK ((`valid_from` < `valid_to`))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `positions`
--

LOCK TABLES `positions` WRITE;
/*!40000 ALTER TABLE `positions` DISABLE KEYS */;
/*!40000 ALTER TABLE `positions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `punch_records`
--

DROP TABLE IF EXISTS `punch_records`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `punch_records` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `device_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `punched_at_utc` datetime(6) NOT NULL,
  `source_local_offset` varchar(8) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `source` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `raw_payload_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `punch_records_employment_id_raw_payload_hash_unique` (`employment_id`,`raw_payload_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `punch_records`
--

LOCK TABLES `punch_records` WRITE;
/*!40000 ALTER TABLE `punch_records` DISABLE KEYS */;
/*!40000 ALTER TABLE `punch_records` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `recovery_codes`
--

DROP TABLE IF EXISTS `recovery_codes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `recovery_codes` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `code_hash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `used_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `recovery_code_unique` (`user_id`,`code_hash`),
  KEY `recovery_codes_user_id_index` (`user_id`),
  KEY `recovery_codes_used_at_index` (`used_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `recovery_codes`
--

LOCK TABLES `recovery_codes` WRITE;
/*!40000 ALTER TABLE `recovery_codes` DISABLE KEYS */;
/*!40000 ALTER TABLE `recovery_codes` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `recruitment_requisitions`
--

DROP TABLE IF EXISTS `recruitment_requisitions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `recruitment_requisitions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `org_unit_id` bigint unsigned NOT NULL,
  `owner_employment_id` bigint unsigned DEFAULT NULL,
  `requisition_no` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `headcount` int unsigned NOT NULL,
  `budget_minor` bigint unsigned DEFAULT NULL,
  `budget_currency` char(3) COLLATE utf8mb4_unicode_ci DEFAULT 'CNY',
  `case_id` bigint unsigned DEFAULT NULL,
  `target_start_date` date DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `recruitment_requisitions_requisition_no_unique` (`requisition_no`),
  KEY `recruitment_requisitions_org_unit_id_index` (`org_unit_id`),
  KEY `recruitment_requisitions_case_id_index` (`case_id`),
  KEY `recruitment_requisitions_owner_employment_idx` (`owner_employment_id`),
  CONSTRAINT `recruitment_requisitions_owner_employment_fk` FOREIGN KEY (`owner_employment_id`) REFERENCES `employments` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `recruitment_requisitions`
--

LOCK TABLES `recruitment_requisitions` WRITE;
/*!40000 ALTER TABLE `recruitment_requisitions` DISABLE KEYS */;
/*!40000 ALTER TABLE `recruitment_requisitions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `report_definitions`
--

DROP TABLE IF EXISTS `report_definitions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `report_definitions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `is_system` tinyint(1) NOT NULL DEFAULT '1',
  `code` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `source_projection` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `as_of_supported` tinyint(1) NOT NULL DEFAULT '1',
  `fields_json` json NOT NULL,
  `filters_json` json NOT NULL,
  `drilldown_route` varchar(200) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `catalog_version` int unsigned NOT NULL DEFAULT '1',
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `created_by` bigint unsigned DEFAULT NULL,
  `updated_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `report_definitions_code_unique` (`code`)
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `report_definitions`
--

LOCK TABLES `report_definitions` WRITE;
/*!40000 ALTER TABLE `report_definitions` DISABLE KEYS */;
INSERT INTO `report_definitions` VALUES (1,1,'WORKFORCE_HEADCOUNT','人力资源报表','按统计日与组织范围统计在职员工及其组织、状态分布。','workforce',1,'[{\"key\": \"employee\", \"label\": \"员工\", \"profile\": \"P1_INTERNAL\", \"exportable\": true}, {\"key\": \"employee_no\", \"label\": \"工号\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}, {\"key\": \"org_path\", \"label\": \"组织\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}, {\"key\": \"status\", \"label\": \"状态\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}]','[{\"key\": \"org_unit_id\", \"type\": \"ORG\", \"label\": \"组织\"}]','/dashboard/metric/headcount',1,1,NULL,NULL,'2026-12-30 23:06:25','2026-12-30 23:29:56'),(2,1,'CONTRACT_EXPIRY','合同到期报表','统计未来 30、60 或 90 天内到期的劳动合同。','workforce',1,'[{\"key\": \"employee\", \"label\": \"员工\", \"profile\": \"P1_INTERNAL\", \"exportable\": true}, {\"key\": \"org_path\", \"label\": \"组织\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}, {\"key\": \"end_date\", \"label\": \"到期日\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}, {\"key\": \"days_remaining\", \"label\": \"剩余天数\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}, {\"key\": \"status\", \"label\": \"合同状态\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}]','[{\"key\": \"window\", \"type\": \"SELECT\", \"label\": \"到期窗口\", \"options\": [\"30\", \"60\", \"90\"]}]','/dashboard/metric/contract_expiring',1,1,NULL,NULL,'2026-12-30 23:06:25','2026-12-30 23:29:56'),(3,1,'PENDING_APPROVALS','待审批时效报表','统计未完成审批事项及其已等待天数。','pending_approvals',1,'[{\"key\": \"case_no\", \"label\": \"事项编号\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}, {\"key\": \"title\", \"label\": \"事项标题\", \"profile\": \"P2_SENSITIVE\", \"exportable\": true}, {\"key\": \"status\", \"label\": \"任务状态\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}, {\"key\": \"age_days\", \"label\": \"已等待天数\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}]','[{\"key\": \"min_age_days\", \"type\": \"SELECT\", \"label\": \"最短等待天数\", \"options\": [\"0\", \"3\", \"7\"]}]','/dashboard/metric/pending_approvals',1,1,NULL,NULL,'2026-12-30 23:06:25','2026-12-30 23:29:56'),(4,1,'LEAVE_LIABILITY','假期负债报表','按员工与假期类型统计剩余假期账本分钟数。','leave_liability',1,'[{\"key\": \"employee\", \"label\": \"员工\", \"profile\": \"P1_INTERNAL\", \"exportable\": true}, {\"key\": \"employee_no\", \"label\": \"工号\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}, {\"key\": \"leave_type\", \"label\": \"假期类型\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}, {\"key\": \"balance_minutes\", \"label\": \"余额（分钟）\", \"profile\": \"P1_INTERNAL\", \"exportable\": true}]','[{\"key\": \"leave_type\", \"type\": \"SELECT\", \"label\": \"假期类型\"}]','/dashboard/metric/leave_liability',1,1,NULL,NULL,'2026-12-30 23:06:25','2026-12-30 23:29:56'),(5,1,'PAYROLL_COST','工资成本报表','统计工资批次的应发、实发与雇主成本；投影未发布时返回不可用，不估算。','payroll_cost',1,'[{\"key\": \"employee\", \"label\": \"员工\", \"profile\": \"P1_INTERNAL\", \"exportable\": true}, {\"key\": \"currency_code\", \"label\": \"币种\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}, {\"key\": \"gross_cents\", \"label\": \"应发工资（元）\", \"profile\": \"P2_SENSITIVE\", \"exportable\": true}, {\"key\": \"net_cents\", \"label\": \"实发工资（元）\", \"profile\": \"P2_SENSITIVE\", \"exportable\": true}, {\"key\": \"employer_cost_cents\", \"label\": \"雇主成本（元）\", \"profile\": \"P2_SENSITIVE\", \"exportable\": true}, {\"key\": \"salary\", \"label\": \"受限薪资明细\", \"profile\": \"P3_RESTRICTED\", \"exportable\": false}]','[]','/dashboard/metric/payroll_cost_by_entity',1,1,NULL,NULL,'2026-12-30 23:06:25','2026-12-30 23:06:25'),(6,1,'RECRUITMENT_FUNNEL','招聘转化报表','按招聘阶段统计候选人数；招聘投影未发布时返回不可用，不推算。','recruitment_funnel',1,'[{\"key\": \"stage\", \"label\": \"阶段\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}, {\"key\": \"count\", \"label\": \"人数\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}, {\"key\": \"org_path\", \"label\": \"组织\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}]','[{\"key\": \"org_unit_id\", \"type\": \"ORG\", \"label\": \"组织\"}]','/dashboard/metric/recruitment_funnel',1,1,NULL,NULL,'2026-12-30 23:06:25','2026-12-30 23:29:56'),(7,1,'TURNOVER','主动离职报表','统计主动离职人数与原因；离职投影未发布时返回不可用，不估算。','turnover',1,'[{\"key\": \"employee\", \"label\": \"员工\", \"profile\": \"P1_INTERNAL\", \"exportable\": true}, {\"key\": \"terminated_on\", \"label\": \"离职日期\", \"profile\": \"P0_PUBLIC\", \"exportable\": true}, {\"key\": \"reason\", \"label\": \"离职原因\", \"profile\": \"P2_SENSITIVE\", \"exportable\": true}]','[]','/dashboard/metric/turnover',1,1,NULL,NULL,'2026-12-30 23:06:25','2026-12-30 23:06:25');
/*!40000 ALTER TABLE `report_definitions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `report_runs`
--

DROP TABLE IF EXISTS `report_runs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `report_runs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `definition_code` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `as_of` date NOT NULL,
  `filters_json` json DEFAULT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'RUNNING',
  `row_count` bigint unsigned NOT NULL DEFAULT '0',
  `requested_by` bigint unsigned NOT NULL,
  `started_at` timestamp NOT NULL,
  `completed_at` timestamp NULL DEFAULT NULL,
  `failure_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `report_runs`
--

LOCK TABLES `report_runs` WRITE;
/*!40000 ALTER TABLE `report_runs` DISABLE KEYS */;
INSERT INTO `report_runs` VALUES (1,'CONTRACT_EXPIRY','2026-12-31','[]','COMPLETED',0,1,'2026-12-30 23:13:15','2026-12-30 23:13:15',NULL,'2026-12-30 23:13:15','2026-12-30 23:13:15'),(2,'WORKFORCE_HEADCOUNT','2026-12-31','[]','COMPLETED',18,1,'2026-12-30 23:29:29','2026-12-30 23:29:29',NULL,'2026-12-30 23:29:29','2026-12-30 23:29:29');
/*!40000 ALTER TABLE `report_runs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `report_subscription_attempts`
--

DROP TABLE IF EXISTS `report_subscription_attempts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `report_subscription_attempts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `execution_id` bigint unsigned NOT NULL,
  `attempt_no` int unsigned NOT NULL,
  `trigger` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `config_revision` int unsigned NOT NULL,
  `recipient_user_id` bigint unsigned NOT NULL,
  `definition_code` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `definition_version` int unsigned DEFAULT NULL,
  `as_of` date NOT NULL,
  `filters_json` json NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'RUNNING',
  `report_run_id` bigint unsigned DEFAULT NULL,
  `failure_class` varchar(24) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `failure_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `worker_token` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `lease_expires_at` datetime(6) DEFAULT NULL,
  `started_at` datetime(6) NOT NULL,
  `completed_at` datetime(6) DEFAULT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `report_sub_attempt_number_unique` (`execution_id`,`attempt_no`),
  KEY `report_sub_attempt_lease_idx` (`status`,`lease_expires_at`),
  KEY `report_subscription_attempts_execution_id_index` (`execution_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `report_subscription_attempts`
--

LOCK TABLES `report_subscription_attempts` WRITE;
/*!40000 ALTER TABLE `report_subscription_attempts` DISABLE KEYS */;
/*!40000 ALTER TABLE `report_subscription_attempts` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `report_subscription_executions`
--

DROP TABLE IF EXISTS `report_subscription_executions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `report_subscription_executions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `subscription_id` bigint unsigned NOT NULL,
  `scheduled_for` datetime(6) NOT NULL,
  `period_key` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `schedule_revision` int unsigned NOT NULL DEFAULT '1',
  `config_revision` int unsigned DEFAULT NULL,
  `recipient_user_id` bigint unsigned NOT NULL,
  `definition_code` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `as_of` date NOT NULL,
  `planned_business_date` date DEFAULT NULL,
  `schedule_timezone` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `filters_json` json NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'QUEUED',
  `report_run_id` bigint unsigned DEFAULT NULL,
  `attempts` int unsigned NOT NULL DEFAULT '0',
  `next_attempt_at` datetime(6) DEFAULT NULL,
  `worker_token` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `lease_expires_at` datetime(6) DEFAULT NULL,
  `notification_id` bigint unsigned DEFAULT NULL,
  `notification_state` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `notification_attempts` int unsigned NOT NULL DEFAULT '0',
  `notification_next_attempt_at` datetime(6) DEFAULT NULL,
  `failure_reason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `failure_class` varchar(24) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `result_kind` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `started_at` datetime(6) DEFAULT NULL,
  `completed_at` datetime(6) DEFAULT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `report_sub_exec_occurrence_unique` (`subscription_id`,`scheduled_for`),
  KEY `report_sub_exec_lease_idx` (`status`,`lease_expires_at`),
  KEY `report_subscription_executions_subscription_id_index` (`subscription_id`),
  KEY `report_sub_schedule_period_idx` (`subscription_id`,`schedule_revision`,`period_key`),
  KEY `report_sub_retry_due_idx` (`status`,`next_attempt_at`),
  KEY `report_sub_notification_due_idx` (`notification_state`,`notification_next_attempt_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `report_subscription_executions`
--

LOCK TABLES `report_subscription_executions` WRITE;
/*!40000 ALTER TABLE `report_subscription_executions` DISABLE KEYS */;
/*!40000 ALTER TABLE `report_subscription_executions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `report_subscription_skips`
--

DROP TABLE IF EXISTS `report_subscription_skips`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `report_subscription_skips` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `subscription_id` bigint unsigned NOT NULL,
  `schedule_revision` int unsigned NOT NULL,
  `skipped_from` datetime(6) NOT NULL,
  `skipped_until` datetime(6) NOT NULL,
  `occurrences` int unsigned NOT NULL,
  `reason` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `observed_at` datetime(6) NOT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `report_sub_skip_subscription_idx` (`subscription_id`,`schedule_revision`,`skipped_from`),
  KEY `report_subscription_skips_subscription_id_index` (`subscription_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `report_subscription_skips`
--

LOCK TABLES `report_subscription_skips` WRITE;
/*!40000 ALTER TABLE `report_subscription_skips` DISABLE KEYS */;
/*!40000 ALTER TABLE `report_subscription_skips` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `report_subscriptions`
--

DROP TABLE IF EXISTS `report_subscriptions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `report_subscriptions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `owner_user_id` bigint unsigned NOT NULL,
  `recipient_user_id` bigint unsigned NOT NULL,
  `definition_code` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `frequency` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `filters_json` json DEFAULT NULL,
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `last_run_at` timestamp NULL DEFAULT NULL,
  `next_run_at` timestamp NULL DEFAULT NULL,
  `anchor_local_date` date DEFAULT NULL,
  `anchor_local_time` time DEFAULT NULL,
  `schedule_revision` int unsigned NOT NULL DEFAULT '1',
  `config_revision` int unsigned NOT NULL DEFAULT '1',
  `schedule_timezone` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `deleted_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `report_subscriptions`
--

LOCK TABLES `report_subscriptions` WRITE;
/*!40000 ALTER TABLE `report_subscriptions` DISABLE KEYS */;
INSERT INTO `report_subscriptions` VALUES (1,1,1,'WORKFORCE_HEADCOUNT','DAILY','[]',1,NULL,'2026-12-31 23:29:56','2026-12-31','07:29:56',1,1,'Asia/Shanghai','2026-12-30 23:29:56','2026-12-30 23:29:56','2026-12-30 23:29:56');
/*!40000 ALTER TABLE `report_subscriptions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `reporting_projection_rows`
--

DROP TABLE IF EXISTS `reporting_projection_rows`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `reporting_projection_rows` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `source_projection` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `business_date` date NOT NULL,
  `metric_code` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `entity_type` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ROW',
  `entity_id` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employment_id` bigint unsigned DEFAULT NULL,
  `org_unit_id` bigint unsigned DEFAULT NULL,
  `label` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,
  `secondary_label` varchar(300) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `numeric_value` bigint NOT NULL DEFAULT '0',
  `attributes_json` json DEFAULT NULL,
  `source_hash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `computed_at` timestamp NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `reporting_projection_metric_identity_unique` (`source_projection`,`business_date`,`metric_code`,`entity_type`,`entity_id`)
) ENGINE=InnoDB AUTO_INCREMENT=40 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `reporting_projection_rows`
--

LOCK TABLES `reporting_projection_rows` WRITE;
/*!40000 ALTER TABLE `reporting_projection_rows` DISABLE KEYS */;
INSERT INTO `reporting_projection_rows` VALUES (1,'workforce','2026-12-31','headcount','EMPLOYMENT','1',1,3,'张伟','平台组 · DEMO-0001','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"张伟\", \"org_path\": \"平台组\", \"employee_no\": \"DEMO-0001\", \"contract_end_date\": null, \"probation_end_date\": null}','21da624689fd68414bad8df4c80b15d97fb062b341ddb55e2b546298c9d1dd80','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(2,'workforce','2026-12-31','headcount','EMPLOYMENT','2',2,3,'李娜','平台组 · DEMO-0002','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"李娜\", \"org_path\": \"平台组\", \"employee_no\": \"DEMO-0002\", \"contract_end_date\": null, \"probation_end_date\": null}','bbf68e5f696ee7cf5e43e99fe6423142a8d27be9575711164533e2bf5e32e95d','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(3,'workforce','2026-12-31','headcount','EMPLOYMENT','3',3,3,'王强','平台组 · DEMO-0003','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"王强\", \"org_path\": \"平台组\", \"employee_no\": \"DEMO-0003\", \"contract_end_date\": null, \"probation_end_date\": null}','c6043872b3de2ee0e6e4829c4f4d9986cd41930fd447f3e01fd181064a39a226','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(4,'workforce','2026-12-31','headcount','EMPLOYMENT','4',4,3,'陈静','平台组 · DEMO-0005','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"陈静\", \"org_path\": \"平台组\", \"employee_no\": \"DEMO-0005\", \"contract_end_date\": null, \"probation_end_date\": null}','819f6f289812d69658f64f7249543a50bdf167be1d1afd84e5ac82a98646ab6f','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(5,'workforce','2026-12-31','headcount','EMPLOYMENT','5',5,3,'刘洋','平台组 · DEMO-0006','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"刘洋\", \"org_path\": \"平台组\", \"employee_no\": \"DEMO-0006\", \"contract_end_date\": null, \"probation_end_date\": null}','02229f8084367bc03e4dac29e3016571b17381af44c5e08570f9b155c0be6328','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(6,'workforce','2026-12-31','headcount','EMPLOYMENT','6',6,4,'赵敏','销售部 · DEMO-0004','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"赵敏\", \"org_path\": \"销售部\", \"employee_no\": \"DEMO-0004\", \"contract_end_date\": null, \"probation_end_date\": null}','4b88002b123d8f137dbcad067101ec59f06e18c851b5e99ceb72279051426328','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(7,'workforce','2026-12-31','headcount','EMPLOYMENT','1001',1001,1,'孙建国','锦禾人事管理系统总部 · E001','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"孙建国\", \"org_path\": \"锦禾人事管理系统总部\", \"employee_no\": \"E001\", \"contract_end_date\": null, \"probation_end_date\": null}','7c212ed74ba3470e28d6eabe6afe005eac06d62396664a7d778a3c9318e7d62f','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(8,'workforce','2026-12-31','headcount','EMPLOYMENT','1002',1002,102,'周晓梅','人力资源部 · E002','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"周晓梅\", \"org_path\": \"人力资源部\", \"employee_no\": \"E002\", \"contract_end_date\": null, \"probation_end_date\": null}','bc5bdf94656d5ec61b197bc7f2704572151e9a500c80c9c655c94ae7d29bcb44','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(9,'workforce','2026-12-31','headcount','EMPLOYMENT','1003',1003,103,'陈志强','财务部 · E003','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"陈志强\", \"org_path\": \"财务部\", \"employee_no\": \"E003\", \"contract_end_date\": null, \"probation_end_date\": null}','69d2e2665c3315c88f0b2f454523cdb8fbe827947dc2205a31c5a467c5f60462','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(10,'workforce','2026-12-31','headcount','EMPLOYMENT','1004',1004,2,'刘雅婷','研发部 · E004','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"刘雅婷\", \"org_path\": \"研发部\", \"employee_no\": \"E004\", \"contract_end_date\": null, \"probation_end_date\": null}','a0623c331046bffc583399d657a62716950912bf3747c852c68e1ccff4187b19','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(11,'workforce','2026-12-31','headcount','EMPLOYMENT','1005',1005,3,'杨磊','平台组 · E005','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"杨磊\", \"org_path\": \"平台组\", \"employee_no\": \"E005\", \"contract_end_date\": null, \"probation_end_date\": null}','d01d6e29ce34166a71a3f30a382065e75d0bbad6faa352f78c41f6b416017eb0','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(12,'workforce','2026-12-31','headcount','EMPLOYMENT','1006',1006,107,'黄丽','技术组 · E006','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"黄丽\", \"org_path\": \"技术组\", \"employee_no\": \"E006\", \"contract_end_date\": null, \"probation_end_date\": null}','bb13eaae648698e6280a5ee325136657bc2ec179ac140d9954a98f2977ac4ddf','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(13,'workforce','2026-12-31','headcount','EMPLOYMENT','1007',1007,107,'吴昊','技术组 · E007','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"吴昊\", \"org_path\": \"技术组\", \"employee_no\": \"E007\", \"contract_end_date\": null, \"probation_end_date\": null}','ad61bee5e1e203b1d9a9e3235ae9560d5e2814f50bcf94f94664e95c3e08e276','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(14,'workforce','2026-12-31','headcount','EMPLOYMENT','1008',1008,4,'徐静','销售部 · E008','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"徐静\", \"org_path\": \"销售部\", \"employee_no\": \"E008\", \"contract_end_date\": null, \"probation_end_date\": null}','a27c54e68a2dfb0342bd01eb3896fd932603a2762ec8989fa934d058db08b69c','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(15,'workforce','2026-12-31','headcount','EMPLOYMENT','1009',1009,4,'马超','销售部 · E009','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"马超\", \"org_path\": \"销售部\", \"employee_no\": \"E009\", \"contract_end_date\": null, \"probation_end_date\": null}','4af75ecd1f9309835588f924218eb35bf8e9f2063dd39a815e8044acc2a44509','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(16,'workforce','2026-12-31','headcount','EMPLOYMENT','1010',1010,106,'朱琳','运营部 · E010','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"朱琳\", \"org_path\": \"运营部\", \"employee_no\": \"E010\", \"contract_end_date\": null, \"probation_end_date\": null}','7dee4eae6a6d9061c136c282bacebdc5e022363d761d2ad69388032269baa955','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(17,'workforce','2026-12-31','headcount','EMPLOYMENT','1011',1011,106,'胡军','运营部 · E011','ACTIVE',1,'{\"status\": \"ACTIVE\", \"employee\": \"胡军\", \"org_path\": \"运营部\", \"employee_no\": \"E011\", \"contract_end_date\": null, \"probation_end_date\": null}','c0bba9159f862708adc21dd4c363e6c43b38d582c94f77c48ff4d0e23e867db8','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(18,'workforce','2026-12-31','headcount','EMPLOYMENT','1012',1012,3,'郭欣','平台组 · E012','PROBATION',1,'{\"status\": \"PROBATION\", \"employee\": \"郭欣\", \"org_path\": \"平台组\", \"employee_no\": \"E012\", \"contract_end_date\": null, \"probation_end_date\": \"2026-03-01\"}','12e9a93865f221c06d6611564196414d485b35c354cbd08dfd6d8b14ee393431','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(19,'workforce','2026-12-31','probation','EMPLOYMENT','1012',1012,3,'郭欣','平台组 · E012','PROBATION',1,'{\"status\": \"PROBATION\", \"employee\": \"郭欣\", \"org_path\": \"平台组\", \"hire_date\": null, \"employee_no\": \"E012\", \"probation_end_date\": \"2026-03-01\"}','403fca2b738e2fd382b664dee8467ca28922c18dd5205171b2da4fe20cc20653','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(20,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','1:1',1,3,'年假','DEMO-0001','ANNUAL',7200,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"DEMO-0001\", \"balance_minutes\": 7200, \"leave_type_code\": \"ANNUAL\"}','c47737fc5904c4aa7a8e3ef831fd45a5ad5f374972e0ed3b87171d003c83c063','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(21,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','2:1',2,3,'年假','DEMO-0002','ANNUAL',7200,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"DEMO-0002\", \"balance_minutes\": 7200, \"leave_type_code\": \"ANNUAL\"}','311317d9fe94cc5b1778319ace9c239ea98ce21581795064e12aa4b92746109b','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(22,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','3:1',3,3,'年假','DEMO-0003','ANNUAL',7200,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"DEMO-0003\", \"balance_minutes\": 7200, \"leave_type_code\": \"ANNUAL\"}','54b97396e2fedbc24ff8a2784f24173c35eccba33bea4c993f04907b51843c37','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(23,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','4:1',4,3,'年假','DEMO-0005','ANNUAL',7200,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"DEMO-0005\", \"balance_minutes\": 7200, \"leave_type_code\": \"ANNUAL\"}','d8de375d85cfde9faee0eaf8b845aa98a000de929542f1cfdc2031c9258070cd','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(24,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','5:1',5,3,'年假','DEMO-0006','ANNUAL',7200,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"DEMO-0006\", \"balance_minutes\": 7200, \"leave_type_code\": \"ANNUAL\"}','77d337d86e46b3052d36d84de2f511ccaef5d1db7a2a75c190eada252b35ede7','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(25,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','6:1',6,4,'年假','DEMO-0004','ANNUAL',7200,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"DEMO-0004\", \"balance_minutes\": 7200, \"leave_type_code\": \"ANNUAL\"}','54a0fb4167cb56a117edebf33a4926100ac7ed1685f68f2fb1152d59823feda6','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(26,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','1001:1',1001,1,'年假','E001','ANNUAL',4800,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"E001\", \"balance_minutes\": 4800, \"leave_type_code\": \"ANNUAL\"}','b766d0f9af2cc4d81a0ae7c54ba9b7f37e17e9d1b7f258c3f4e81945206da61b','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(27,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','1002:1',1002,102,'年假','E002','ANNUAL',4800,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"E002\", \"balance_minutes\": 4800, \"leave_type_code\": \"ANNUAL\"}','31f0e98c5f1a64e49b1e23074bc1d7576fd08235444c5a5f3276b7c5e793cce4','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(28,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','1003:1',1003,103,'年假','E003','ANNUAL',4800,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"E003\", \"balance_minutes\": 4800, \"leave_type_code\": \"ANNUAL\"}','a7706cd2762c58906548ead874fea77429dd4576875d3f97304935d1ee02ad2a','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(29,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','1004:1',1004,2,'年假','E004','ANNUAL',4800,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"E004\", \"balance_minutes\": 4800, \"leave_type_code\": \"ANNUAL\"}','086626d0a6c56e6df163b05a03f39f5c8fb74aa4ff2a38a939d172754afc7f2d','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(30,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','1005:1',1005,3,'年假','E005','ANNUAL',4800,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"E005\", \"balance_minutes\": 4800, \"leave_type_code\": \"ANNUAL\"}','e8e455ee13aaa25d8b7a8427f22e26b32f25c2bc8c42c4e59d05ee6a7a27fe52','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(31,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','1006:1',1006,107,'年假','E006','ANNUAL',4800,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"E006\", \"balance_minutes\": 4800, \"leave_type_code\": \"ANNUAL\"}','a08a3c1a64f27cbeb2728d387a25ce1e246b88ea95a4b7868eead9bc01c43a24','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(32,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','1007:1',1007,107,'年假','E007','ANNUAL',4800,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"E007\", \"balance_minutes\": 4800, \"leave_type_code\": \"ANNUAL\"}','37ced1f60f8477e098f15d892886dee3f14dc743bd3bdf1959a756e89a1f34a2','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(33,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','1008:1',1008,4,'年假','E008','ANNUAL',4800,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"E008\", \"balance_minutes\": 4800, \"leave_type_code\": \"ANNUAL\"}','a34a15260f33f18850ea8dcb9341d225fc8ba301ed9005fa78a4157180072d74','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(34,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','1009:1',1009,4,'年假','E009','ANNUAL',4800,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"E009\", \"balance_minutes\": 4800, \"leave_type_code\": \"ANNUAL\"}','3ce02956de552eaf70273a13e6ea0bfe7138f83e035c94b06f4593440e567b1c','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(35,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','1010:1',1010,106,'年假','E010','ANNUAL',4800,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"E010\", \"balance_minutes\": 4800, \"leave_type_code\": \"ANNUAL\"}','c623b4cd29d67966d8e4f43047dcbc911cca6a6de9cbd44af86b3b5a209218e2','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(36,'leave_liability','2026-12-31','leave_liability','LEAVE_BALANCE','1011:1',1011,106,'年假','E011','ANNUAL',4800,'{\"employee\": null, \"leave_type\": \"年假\", \"employee_no\": \"E011\", \"balance_minutes\": 4800, \"leave_type_code\": \"ANNUAL\"}','0b2e8d08dd7b956a35655386d6dcd44edace87b7fc9680817dd32eba3a0954a8','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(37,'workforce','2026-12-31','source_sync','SOURCE_SYNC','workforce',NULL,NULL,'员工主数据投影同步标记',NULL,'AVAILABLE',0,'{\"source\": \"workforce\", \"fingerprint\": \"3ca1a88f05ac4e465709cf45a161083b3d4c1aa17a30ffda64c37124b4e8acf8\"}','ee95141751f6b668c2de13b1fc33b66ec423043a48f2be1a013582157e339da5','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(38,'payroll_cost','2026-12-31','source_sync','SOURCE_SYNC','payroll_cost',NULL,NULL,'薪酬成本投影同步标记',NULL,'AVAILABLE',0,'{\"source\": \"payroll_cost\", \"available\": true}','4060332ed619ba15f823d145ba09dca7e006549c4d860bc1bdba4420a240cd88','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39'),(39,'recruitment_funnel','2026-12-31','source_sync','SOURCE_SYNC','recruitment_funnel',NULL,NULL,'招聘漏斗投影同步标记',NULL,'AVAILABLE',0,'{\"source\": \"recruitment_funnel\", \"available\": true}','d2473b5980a3a582b01d0bcb96dde4febfdeef474c70143f73fd9a1f5285b9b4','2026-12-30 23:05:39','2026-12-30 23:05:39','2026-12-30 23:05:39');
/*!40000 ALTER TABLE `reporting_projection_rows` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `requisition_openings`
--

DROP TABLE IF EXISTS `requisition_openings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `requisition_openings` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `requisition_id` bigint unsigned NOT NULL,
  `channel` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'OPEN',
  `published_at` timestamp NULL DEFAULT NULL,
  `closed_at` timestamp NULL DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `requisition_openings_requisition_id_channel_unique` (`requisition_id`,`channel`),
  KEY `requisition_openings_requisition_id_index` (`requisition_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `requisition_openings`
--

LOCK TABLES `requisition_openings` WRITE;
/*!40000 ALTER TABLE `requisition_openings` DISABLE KEYS */;
/*!40000 ALTER TABLE `requisition_openings` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `retention_purge_runs`
--

DROP TABLE IF EXISTS `retention_purge_runs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `retention_purge_runs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `retention_class` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mode` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `candidates` int unsigned NOT NULL DEFAULT '0',
  `held` int unsigned NOT NULL DEFAULT '0',
  `purged` int unsigned NOT NULL DEFAULT '0',
  `report_json` json DEFAULT NULL,
  `started_at` timestamp NULL DEFAULT NULL,
  `finished_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `retention_purge_runs`
--

LOCK TABLES `retention_purge_runs` WRITE;
/*!40000 ALTER TABLE `retention_purge_runs` DISABLE KEYS */;
/*!40000 ALTER TABLE `retention_purge_runs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `role_capabilities`
--

DROP TABLE IF EXISTS `role_capabilities`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `role_capabilities` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `role_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `capability_code` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `anchor_type` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SELF',
  `anchor_id` bigint unsigned DEFAULT NULL,
  `field_profile` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'P0_PUBLIC',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `anchor_mode` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'FIXED',
  `anchor_key` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `role_capability_grant_unique` (`role_code`,`capability_code`,`anchor_type`,`anchor_mode`,`anchor_key`)
) ENGINE=InnoDB AUTO_INCREMENT=435 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `role_capabilities`
--

LOCK TABLES `role_capabilities` WRITE;
/*!40000 ALTER TABLE `role_capabilities` DISABLE KEYS */;
INSERT INTO `role_capabilities` VALUES (1,'SUPER_ADMIN','*','COMPANY',NULL,'P3_RESTRICTED','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(2,'SYSTEM_ADMIN','iam.page.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(3,'SYSTEM_ADMIN','iam.page.create','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(4,'SYSTEM_ADMIN','iam.page.update','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(5,'SYSTEM_ADMIN','iam.page.delete','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(6,'SYSTEM_ADMIN','iam.page.publish','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(7,'SYSTEM_ADMIN','iam.page.disable','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(8,'SYSTEM_ADMIN','iam.page.sync','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(9,'SYSTEM_ADMIN','iam.page.bind-permission','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(10,'SYSTEM_ADMIN','iam.permission.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(11,'SYSTEM_ADMIN','iam.permission.create','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(12,'SYSTEM_ADMIN','iam.permission.update','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(13,'SYSTEM_ADMIN','iam.permission.retire','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(14,'SYSTEM_ADMIN','iam.permission.activate','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(15,'SYSTEM_ADMIN','iam.role.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(16,'SYSTEM_ADMIN','iam.role.create','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(17,'SYSTEM_ADMIN','iam.role.update','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(18,'SYSTEM_ADMIN','iam.role.delete','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(19,'SYSTEM_ADMIN','iam.role.copy','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(20,'SYSTEM_ADMIN','iam.role.authorize','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(21,'SYSTEM_ADMIN','iam.role.assign-users','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(22,'SYSTEM_ADMIN','iam.user.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(23,'SYSTEM_ADMIN','iam.user.create','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(24,'SYSTEM_ADMIN','iam.user.update','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(25,'SYSTEM_ADMIN','iam.user.disable','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(26,'SYSTEM_ADMIN','iam.user.reset-password','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(27,'SYSTEM_ADMIN','iam.user.assign-roles','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(28,'SYSTEM_ADMIN','iam.user.revoke-session','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(29,'SYSTEM_ADMIN','iam.audit.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(30,'SYSTEM_ADMIN','iam.audit.export','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(31,'SYSTEM_ADMIN','iam.user.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(32,'SYSTEM_ADMIN','iam.role.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(33,'SYSTEM_ADMIN','iam.binding.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(34,'SYSTEM_ADMIN','iam.menu.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(35,'SYSTEM_ADMIN','iam.scope.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(36,'SYSTEM_ADMIN','iam.field.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(37,'SYSTEM_ADMIN','platform.settings.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(38,'SYSTEM_ADMIN','system.settings.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(39,'SYSTEM_ADMIN','system.dictionary.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(40,'SYSTEM_ADMIN','system.parameter.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(41,'SYSTEM_ADMIN','platform.feature.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(42,'SYSTEM_ADMIN','time.calendar.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(43,'SYSTEM_ADMIN','platform.import.job.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(44,'SYSTEM_ADMIN','iam.session.manage','SELF',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(45,'HR_ADMIN','people.employee.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(46,'HR_ADMIN','people.employee.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(47,'HR_ADMIN','people.assignment.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(48,'HR_ADMIN','people.contract.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(49,'HR_ADMIN','people.contract.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(50,'HR_ADMIN','people.contract.delete','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(51,'HR_ADMIN','people.contract.restore','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(52,'HR_ADMIN','people.employee.archive','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(53,'HR_ADMIN','people.employee.restore','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(54,'HR_ADMIN','org.unit.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(55,'HR_ADMIN','org.unit.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(56,'HR_ADMIN','org.tree.read','COMPANY',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(57,'HR_ADMIN','org.position.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(58,'HR_ADMIN','org.position.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(59,'HR_ADMIN','org.position.export','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(60,'HR_ADMIN','org.unit.export','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(61,'HR_ADMIN','people.employee.export','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(62,'HR_ADMIN','people.contract.export','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(63,'HR_ADMIN','people.document.download','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(64,'HR_ADMIN','workflow.template.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(65,'HR_ADMIN','iam.permission.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(66,'HR_ADMIN','iam.menu.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(67,'HR_ADMIN','iam.scope.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(68,'HR_ADMIN','iam.field.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(69,'HR_ADMIN','time.calendar.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(70,'HR_ADMIN','time.overtime.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(71,'HR_ADMIN','time.overtime.request','COMPANY',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(72,'HR_ADMIN','time.overtime.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(73,'HR_ADMIN','time.overtime.confirm','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(74,'HR_ADMIN','time.travel.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(75,'HR_ADMIN','time.travel.request','COMPANY',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(76,'HR_ADMIN','time.travel.approve','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(77,'HR_ADMIN','time.travel.expense','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(78,'HR_ADMIN','performance.calibration.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(79,'HR_ADMIN','performance.report.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(80,'HR_ADMIN','recruitment.requisition.export','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(81,'HR_ADMIN','engagement.notice.publish','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(82,'HR_ADMIN','engagement.notice.export','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(83,'HR_ADMIN','notification.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(84,'HR_ADMIN','notification.template.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(85,'HR_ADMIN','notification.delivery.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(86,'HR_ADMIN','benefit.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(87,'HR_ADMIN','benefit.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(88,'HR_ADMIN','reporting.report.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(89,'HR_ADMIN','reporting.definition.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(90,'HR_ADMIN','reporting.subscription.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(91,'HR_ADMIN','reporting.export.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(92,'HR_ADMIN','platform.settings.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(93,'HR_ADMIN','system.settings.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(94,'HR_ADMIN','workflow.case.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(95,'HR_ADMIN','workflow.case.create','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(96,'HR_ADMIN','workflow.case.decide','CASE',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_case'),(97,'HR_ADMIN','time.attendance.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(98,'HR_ADMIN','time.attendance.export','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(99,'HR_ADMIN','time.attendance.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(100,'HR_ADMIN','time.punch.import','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(101,'HR_ADMIN','time.attendance.correct.request','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(102,'HR_ADMIN','time.leave.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(103,'HR_ADMIN','time.leave.ledger.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(104,'HR_ADMIN','time.leave.type.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(105,'HR_ADMIN','time.leave.policy.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(106,'HR_ADMIN','time.leave.policy.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(107,'HR_ADMIN','time.leave.request.on-behalf','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(108,'HR_ADMIN','time.leave.admin','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(109,'HR_ADMIN','time.calendar.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(110,'HR_ADMIN','time.shift.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(111,'HR_ADMIN','iam.user.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(112,'HR_ADMIN','iam.user.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(113,'HR_ADMIN','iam.user.create','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(114,'HR_ADMIN','iam.user.update','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(115,'HR_ADMIN','iam.user.disable','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(116,'HR_ADMIN','iam.user.reset-password','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(117,'HR_ADMIN','iam.user.assign-roles','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(118,'HR_ADMIN','iam.user.revoke-session','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(119,'HR_ADMIN','lifecycle.case.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(120,'HR_ADMIN','recruitment.requisition.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(121,'HR_ADMIN','recruitment.requisition.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(122,'HR_ADMIN','recruitment.board.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(123,'HR_ADMIN','recruitment.budget.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(124,'HR_ADMIN','recruitment.candidate.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(125,'HR_ADMIN','recruitment.candidate.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(126,'HR_ADMIN','recruitment.interview.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(127,'HR_ADMIN','recruitment.offer.manage','COMPANY',NULL,'P3_RESTRICTED','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(128,'HR_ADMIN','recruitment.offer.accept','COMPANY',NULL,'P3_RESTRICTED','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(129,'HR_ADMIN','performance.cycle.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(130,'HR_ADMIN','performance.cycle.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(131,'HR_ADMIN','performance.review.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(132,'HR_ADMIN','performance.review.submit','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(133,'HR_ADMIN','performance.appeal.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(134,'HR_ADMIN','training.program.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(135,'HR_ADMIN','training.program.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(136,'HR_ADMIN','training.session.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(137,'HR_ADMIN','training.enrollment.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(138,'HR_ADMIN','training.completion.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(139,'HR_ADMIN','training.report.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(140,'HR_ADMIN','lifecycle.onboarding.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(141,'HR_ADMIN','lifecycle.probation.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(142,'HR_ADMIN','lifecycle.transfer.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(143,'HR_ADMIN','lifecycle.terms.manage','COMPANY',NULL,'P3_RESTRICTED','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(144,'HR_ADMIN','lifecycle.offboard.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(145,'HR_ADMIN','lifecycle.contract.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(146,'HR_ADMIN','lifecycle.rehire.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(147,'HR_ADMIN','lifecycle.checklist.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(148,'HR_ADMIN','reporting.dashboard.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(149,'HR_ADMIN','engagement.notice.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(150,'HR_ADMIN','engagement.notice.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(151,'HR_ADMIN','reporting.export','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(152,'HR_ADMIN','org.position.qualification.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(153,'HR_ADMIN','org.position.grade.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(154,'HR_ADMIN','org.position.staff.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(155,'HR_ADMIN','lifecycle.secondment.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(156,'HR_ADMIN','people.document.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(157,'HR_ADMIN','people.contract.template.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(158,'HR_ADMIN','people.contract.amend','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(159,'HR_ADMIN','people.contract.terminate','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(160,'HR_ADMIN','time.attendance.rule.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(161,'HR_ADMIN','time.timeoff.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(162,'HR_ADMIN','time.travel.policy.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(163,'HR_ADMIN','time.travel.policy.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(164,'HR_ADMIN','time.travel.expense.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(165,'HR_ADMIN','performance.indicator.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(166,'HR_ADMIN','performance.goal.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(167,'HR_ADMIN','performance.feedback.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(168,'HR_ADMIN','performance.result.publish','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(169,'HR_ADMIN','recruitment.candidate.import','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(170,'HR_ADMIN','recruitment.talent-pool.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(171,'HR_ADMIN','recruitment.candidate.convert','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(172,'HR_ADMIN','training.plan.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(173,'HR_ADMIN','training.record.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(174,'HR_ADMIN','platform.import.job.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(175,'HR_ADMIN','people.employee.import','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(176,'HR_ADMIN','org.unit.import','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(177,'HR_ADMIN','org.position.import','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(178,'HR_ADMIN','people.contract.import','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(179,'HR_ADMIN','time.attendance.import','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(180,'HR_ADMIN','time.leave.import','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(181,'HR_ADMIN','benefit.import','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(182,'HR_ADMIN','iam.session.manage','SELF',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(183,'ONBOARDING_CLERK','people.employee.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(184,'ONBOARDING_CLERK','people.employee.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(185,'ONBOARDING_CLERK','lifecycle.onboarding.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(186,'ONBOARDING_CLERK','org.tree.read','COMPANY',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(187,'ONBOARDING_CLERK','org.unit.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(188,'ONBOARDING_CLERK','org.position.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(189,'ONBOARDING_CLERK','workflow.case.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(190,'ONBOARDING_CLERK','iam.session.manage','SELF',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(191,'HR_SPECIALIST','people.employee.read','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(192,'HR_SPECIALIST','people.employee.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(193,'HR_SPECIALIST','people.employee.archive','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(194,'HR_SPECIALIST','people.assignment.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(195,'HR_SPECIALIST','people.contract.read','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(196,'HR_SPECIALIST','people.contract.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(197,'HR_SPECIALIST','org.unit.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(198,'HR_SPECIALIST','org.tree.read','ORG_SUBTREE',1,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(199,'HR_SPECIALIST','org.position.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(200,'HR_SPECIALIST','org.position.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(201,'HR_SPECIALIST','people.employee.export','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(202,'HR_SPECIALIST','people.contract.export','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(203,'HR_SPECIALIST','people.document.download','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(204,'HR_SPECIALIST','time.overtime.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(205,'HR_SPECIALIST','time.overtime.request','ORG_SUBTREE',1,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(206,'HR_SPECIALIST','time.overtime.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(207,'HR_SPECIALIST','time.travel.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(208,'HR_SPECIALIST','time.travel.request','ORG_SUBTREE',1,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(209,'HR_SPECIALIST','time.travel.approve','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(210,'HR_SPECIALIST','time.travel.expense','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(211,'HR_SPECIALIST','notification.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(212,'HR_SPECIALIST','platform.settings.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(213,'HR_SPECIALIST','reporting.report.read','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(214,'HR_SPECIALIST','reporting.definition.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(215,'HR_SPECIALIST','reporting.subscription.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(216,'HR_SPECIALIST','workflow.case.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(217,'HR_SPECIALIST','workflow.case.create','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(218,'HR_SPECIALIST','workflow.case.decide','CASE',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_case'),(219,'HR_SPECIALIST','lifecycle.case.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(220,'HR_SPECIALIST','lifecycle.onboarding.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(221,'HR_SPECIALIST','lifecycle.probation.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(222,'HR_SPECIALIST','lifecycle.transfer.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(223,'HR_SPECIALIST','lifecycle.terms.manage','ORG_SUBTREE',1,'P3_RESTRICTED','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(224,'HR_SPECIALIST','lifecycle.offboard.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(225,'HR_SPECIALIST','lifecycle.contract.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(226,'HR_SPECIALIST','lifecycle.rehire.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(227,'HR_SPECIALIST','lifecycle.checklist.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(228,'HR_SPECIALIST','time.leave.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(229,'HR_SPECIALIST','time.attendance.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(230,'HR_SPECIALIST','time.leave.ledger.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(231,'HR_SPECIALIST','time.leave.type.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(232,'HR_SPECIALIST','time.leave.policy.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(233,'HR_SPECIALIST','time.leave.policy.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(234,'HR_SPECIALIST','time.leave.request.on-behalf','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(235,'HR_SPECIALIST','time.calendar.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(236,'HR_SPECIALIST','time.shift.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(237,'HR_SPECIALIST','reporting.dashboard.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(238,'HR_SPECIALIST','org.position.qualification.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(239,'HR_SPECIALIST','org.position.staff.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(240,'HR_SPECIALIST','lifecycle.secondment.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(241,'HR_SPECIALIST','people.document.read','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(242,'HR_SPECIALIST','people.contract.amend','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(243,'HR_SPECIALIST','time.travel.expense.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(244,'HR_SPECIALIST','platform.import.job.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(245,'HR_SPECIALIST','people.employee.import','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(246,'HR_SPECIALIST','org.unit.import','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(247,'HR_SPECIALIST','org.position.import','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(248,'HR_SPECIALIST','people.contract.import','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(249,'HR_SPECIALIST','time.attendance.import','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(250,'HR_SPECIALIST','time.leave.import','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(251,'HR_SPECIALIST','iam.session.manage','SELF',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(252,'RECRUITER','talent.recruitment.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(253,'RECRUITER','recruitment.requisition.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(254,'RECRUITER','recruitment.requisition.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(255,'RECRUITER','recruitment.board.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(256,'RECRUITER','recruitment.budget.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(257,'RECRUITER','recruitment.candidate.read','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(258,'RECRUITER','recruitment.candidate.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(259,'RECRUITER','recruitment.interview.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(260,'RECRUITER','recruitment.offer.manage','ORG_SUBTREE',1,'P3_RESTRICTED','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(261,'RECRUITER','recruitment.offer.accept','ORG_SUBTREE',1,'P3_RESTRICTED','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(262,'RECRUITER','lifecycle.case.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(263,'RECRUITER','lifecycle.onboarding.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(264,'RECRUITER','workflow.case.read','CASE',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_case'),(265,'RECRUITER','workflow.case.create','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(266,'RECRUITER','people.employee.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(267,'RECRUITER','org.tree.read','ORG_SUBTREE',1,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(268,'RECRUITER','org.unit.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(269,'RECRUITER','recruitment.requisition.export','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(270,'RECRUITER','people.document.download','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(271,'RECRUITER','notification.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(272,'RECRUITER','reporting.report.read','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(273,'RECRUITER','reporting.dashboard.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(274,'RECRUITER','recruitment.candidate.import','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(275,'RECRUITER','recruitment.evaluation.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(276,'RECRUITER','recruitment.communication.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(277,'RECRUITER','recruitment.talent-pool.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(278,'RECRUITER','recruitment.candidate.convert','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(279,'RECRUITER','platform.import.job.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(280,'RECRUITER','iam.session.manage','SELF',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(281,'PAYROLL_SPECIALIST','payroll.run.read','PAYROLL_RUN',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_run'),(282,'PAYROLL_SPECIALIST','payroll.run.prepare','PAYROLL_RUN',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_run'),(283,'PAYROLL_SPECIALIST','payroll.configuration.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(284,'PAYROLL_SPECIALIST','payroll.payslip.read','PAYROLL_RUN',NULL,'P3_RESTRICTED','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_run'),(285,'PAYROLL_SPECIALIST','payroll.export','PAYROLL_RUN',NULL,'P3_RESTRICTED','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_run'),(286,'PAYROLL_SPECIALIST','payroll.parameters.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(287,'PAYROLL_SPECIALIST','payroll.run.correct','PAYROLL_RUN',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_run'),(288,'PAYROLL_SPECIALIST','people.contract.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(289,'PAYROLL_SPECIALIST','people.employee.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(290,'PAYROLL_SPECIALIST','reporting.dashboard.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(291,'PAYROLL_SPECIALIST','reporting.report.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(292,'PAYROLL_SPECIALIST','notification.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(293,'PAYROLL_SPECIALIST','payroll.compensation.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(294,'PAYROLL_SPECIALIST','payroll.compensation.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(295,'PAYROLL_SPECIALIST','time.overtime.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(296,'PAYROLL_SPECIALIST','time.overtime.settle','PAYROLL_RUN',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_run'),(297,'PAYROLL_SPECIALIST','time.timeoff.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(298,'PAYROLL_SPECIALIST','platform.import.job.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(299,'PAYROLL_SPECIALIST','payroll.compensation.import','COMPANY',NULL,'P3_RESTRICTED','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(300,'PAYROLL_SPECIALIST','benefit.import','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(301,'PAYROLL_SPECIALIST','iam.session.manage','SELF',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(302,'PAYROLL_APPROVER','payroll.run.read','PAYROLL_RUN',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_run'),(303,'PAYROLL_APPROVER','payroll.configuration.publish','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(304,'PAYROLL_APPROVER','payroll.run.review','PAYROLL_RUN',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_run'),(305,'PAYROLL_APPROVER','payroll.run.approve','PAYROLL_RUN',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_run'),(306,'PAYROLL_APPROVER','payroll.run.publish','PAYROLL_RUN',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_run'),(307,'PAYROLL_APPROVER','payroll.run.close','PAYROLL_RUN',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_run'),(308,'PAYROLL_APPROVER','payroll.payslip.read','PAYROLL_RUN',NULL,'P3_RESTRICTED','2026-12-30 22:54:49','2026-12-30 22:54:49','DYNAMIC','assigned_run'),(309,'PAYROLL_APPROVER','payroll.parameters.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(310,'PAYROLL_APPROVER','people.employee.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(311,'PAYROLL_APPROVER','reporting.dashboard.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(312,'PAYROLL_APPROVER','reporting.report.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(313,'PAYROLL_APPROVER','notification.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(314,'PAYROLL_APPROVER','payroll.compensation.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(315,'PAYROLL_APPROVER','payroll.salary-adjustment.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(316,'PAYROLL_APPROVER','iam.session.manage','SELF',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(317,'ATTENDANCE_SPECIALIST','time.attendance.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(318,'ATTENDANCE_SPECIALIST','time.attendance.export','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(319,'ATTENDANCE_SPECIALIST','time.attendance.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(320,'ATTENDANCE_SPECIALIST','time.leave.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(321,'ATTENDANCE_SPECIALIST','time.leave.admin','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(322,'ATTENDANCE_SPECIALIST','time.punch.import','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(323,'ATTENDANCE_SPECIALIST','time.attendance.correct.request','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(324,'ATTENDANCE_SPECIALIST','time.calendar.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(325,'ATTENDANCE_SPECIALIST','time.shift.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(326,'ATTENDANCE_SPECIALIST','time.leave.ledger.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(327,'ATTENDANCE_SPECIALIST','time.leave.type.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(328,'ATTENDANCE_SPECIALIST','time.leave.policy.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(329,'ATTENDANCE_SPECIALIST','time.leave.policy.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(330,'ATTENDANCE_SPECIALIST','people.employee.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(331,'ATTENDANCE_SPECIALIST','org.tree.read','ORG_SUBTREE',1,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(332,'ATTENDANCE_SPECIALIST','reporting.dashboard.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(333,'ATTENDANCE_SPECIALIST','time.overtime.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(334,'ATTENDANCE_SPECIALIST','time.overtime.request','ORG_SUBTREE',1,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(335,'ATTENDANCE_SPECIALIST','time.overtime.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(336,'ATTENDANCE_SPECIALIST','time.travel.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(337,'ATTENDANCE_SPECIALIST','time.travel.request','ORG_SUBTREE',1,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(338,'ATTENDANCE_SPECIALIST','time.travel.approve','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(339,'ATTENDANCE_SPECIALIST','time.travel.expense','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(340,'ATTENDANCE_SPECIALIST','time.calendar.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(341,'ATTENDANCE_SPECIALIST','people.document.download','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(342,'ATTENDANCE_SPECIALIST','reporting.report.read','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(343,'ATTENDANCE_SPECIALIST','notification.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(344,'ATTENDANCE_SPECIALIST','platform.settings.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(345,'ATTENDANCE_SPECIALIST','time.attendance.rule.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(346,'ATTENDANCE_SPECIALIST','time.attendance.rule.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(347,'ATTENDANCE_SPECIALIST','time.shift.schedule.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(348,'ATTENDANCE_SPECIALIST','time.shift.schedule.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(349,'ATTENDANCE_SPECIALIST','time.attendance.device.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(350,'ATTENDANCE_SPECIALIST','time.overtime.confirm','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(351,'ATTENDANCE_SPECIALIST','time.attendance.reopen','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(352,'ATTENDANCE_SPECIALIST','platform.import.job.manage','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(353,'ATTENDANCE_SPECIALIST','time.attendance.import','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(354,'ATTENDANCE_SPECIALIST','time.leave.import','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(355,'ATTENDANCE_SPECIALIST','iam.session.manage','SELF',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(356,'LINE_MANAGER','workflow.case.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(357,'LINE_MANAGER','workflow.case.decide','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(358,'LINE_MANAGER','performance.cycle.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(359,'LINE_MANAGER','performance.review.manage','MANAGED',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(360,'LINE_MANAGER','performance.review.submit','MANAGED',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(361,'LINE_MANAGER','training.report.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(362,'LINE_MANAGER','time.attendance.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(363,'LINE_MANAGER','time.leave.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(364,'LINE_MANAGER','time.leave.ledger.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(365,'LINE_MANAGER','time.attendance.correct.request','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(366,'LINE_MANAGER','people.employee.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(367,'LINE_MANAGER','lifecycle.case.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(368,'LINE_MANAGER','lifecycle.probation.manage','MANAGED',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(369,'LINE_MANAGER','lifecycle.transfer.manage','MANAGED',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(370,'LINE_MANAGER','org.tree.read','MANAGED',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(371,'LINE_MANAGER','engagement.notice.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(372,'LINE_MANAGER','reporting.dashboard.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(373,'LINE_MANAGER','time.overtime.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(374,'LINE_MANAGER','time.overtime.request','MANAGED',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(375,'LINE_MANAGER','time.travel.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(376,'LINE_MANAGER','time.travel.request','MANAGED',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(377,'LINE_MANAGER','time.travel.expense','MANAGED',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(378,'LINE_MANAGER','reporting.report.read','MANAGED',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(379,'LINE_MANAGER','notification.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(380,'LINE_MANAGER','org.position.staff.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(381,'LINE_MANAGER','time.shift.schedule.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(382,'LINE_MANAGER','time.overtime.confirm','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(383,'LINE_MANAGER','time.timeoff.read','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(384,'LINE_MANAGER','time.travel.approve','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(385,'LINE_MANAGER','performance.goal.manage','MANAGED',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(386,'LINE_MANAGER','performance.feedback.manage','MANAGED',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(387,'LINE_MANAGER','recruitment.evaluation.manage','MANAGED',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(388,'LINE_MANAGER','training.feedback.manage','MANAGED',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(389,'LINE_MANAGER','iam.session.manage','SELF',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(390,'AUDITOR','iam.audit.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(391,'AUDITOR','iam.user.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(392,'AUDITOR','org.tree.read','COMPANY',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(393,'AUDITOR','reporting.dashboard.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(394,'AUDITOR','iam.permission.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(395,'AUDITOR','reporting.report.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(396,'AUDITOR','notification.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(397,'AUDITOR','iam.session.manage','SELF',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(398,'TRAINING_ADMIN','training.program.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(399,'TRAINING_ADMIN','training.program.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(400,'TRAINING_ADMIN','training.session.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(401,'TRAINING_ADMIN','training.enrollment.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(402,'TRAINING_ADMIN','training.completion.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(403,'TRAINING_ADMIN','training.report.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(404,'TRAINING_ADMIN','people.employee.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(405,'TRAINING_ADMIN','org.tree.read','COMPANY',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(406,'TRAINING_ADMIN','reporting.report.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(407,'TRAINING_ADMIN','notification.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(408,'TRAINING_ADMIN','performance.indicator.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(409,'TRAINING_ADMIN','training.plan.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(410,'TRAINING_ADMIN','training.course.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(411,'TRAINING_ADMIN','training.checkin.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(412,'TRAINING_ADMIN','training.exam.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(413,'TRAINING_ADMIN','training.feedback.manage','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(414,'TRAINING_ADMIN','training.record.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(415,'TRAINING_ADMIN','iam.session.manage','SELF',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(416,'BENEFITS_ADMIN','benefit.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(417,'BENEFITS_ADMIN','benefit.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(418,'BENEFITS_ADMIN','payroll.parameters.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(419,'BENEFITS_ADMIN','people.employee.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(420,'BENEFITS_ADMIN','org.tree.read','COMPANY',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(421,'BENEFITS_ADMIN','reporting.report.read','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(422,'BENEFITS_ADMIN','notification.read','COMPANY',NULL,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(423,'BENEFITS_ADMIN','platform.import.job.manage','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(424,'BENEFITS_ADMIN','benefit.import','COMPANY',NULL,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(425,'BENEFITS_ADMIN','iam.session.manage','SELF',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0'),(426,'REPORT_VIEWER','reporting.dashboard.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(427,'REPORT_VIEWER','reporting.export','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(428,'REPORT_VIEWER','reporting.export.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(429,'REPORT_VIEWER','reporting.report.read','ORG_SUBTREE',1,'P2_SENSITIVE','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(430,'REPORT_VIEWER','org.tree.read','ORG_SUBTREE',1,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(431,'REPORT_VIEWER','people.employee.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(432,'REPORT_VIEWER','notification.read','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(433,'REPORT_VIEWER','reporting.definition.manage','ORG_SUBTREE',1,'P1_INTERNAL','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','1'),(434,'REPORT_VIEWER','iam.session.manage','SELF',NULL,'P0_PUBLIC','2026-12-30 22:54:49','2026-12-30 22:54:49','FIXED','0');
/*!40000 ALTER TABLE `role_capabilities` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `role_pages`
--

DROP TABLE IF EXISTS `role_pages`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `role_pages` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `role_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `page_code` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` timestamp NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `role_pages_role_page_unique` (`role_code`,`page_code`),
  KEY `role_pages_role_code_index` (`role_code`)
) ENGINE=InnoDB AUTO_INCREMENT=182 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `role_pages`
--

LOCK TABLES `role_pages` WRITE;
/*!40000 ALTER TABLE `role_pages` DISABLE KEYS */;
INSERT INTO `role_pages` VALUES (1,'SUPER_ADMIN','dashboard','2026-12-30 22:54:49'),(2,'SUPER_ADMIN','employee-detail','2026-12-30 22:54:49'),(3,'SUPER_ADMIN','forbidden','2026-12-30 22:54:49'),(4,'SUPER_ADMIN','reports','2026-12-30 22:54:49'),(5,'SUPER_ADMIN','hr-contracts-by-id','2026-12-30 22:54:49'),(6,'SUPER_ADMIN','hr-movements-by-id','2026-12-30 22:54:49'),(7,'SUPER_ADMIN','login','2026-12-30 22:54:49'),(8,'SUPER_ADMIN','hr-employees','2026-12-30 22:54:49'),(9,'SUPER_ADMIN','not-found','2026-12-30 22:54:49'),(10,'SUPER_ADMIN','payroll-run-detail','2026-12-30 22:54:49'),(11,'SUPER_ADMIN','performance-cycle-detail','2026-12-30 22:54:49'),(12,'SUPER_ADMIN','recruitment-candidates-by-id','2026-12-30 22:54:49'),(13,'SUPER_ADMIN','hr-departments','2026-12-30 22:54:49'),(14,'SUPER_ADMIN','hr-positions','2026-12-30 22:54:49'),(15,'SUPER_ADMIN','workflow-case-detail','2026-12-30 22:54:49'),(16,'SUPER_ADMIN','workspace','2026-12-30 22:54:49'),(17,'SUPER_ADMIN','hr-movements','2026-12-30 22:54:49'),(18,'SUPER_ADMIN','hr-contracts','2026-12-30 22:54:49'),(19,'SUPER_ADMIN','attendance','2026-12-30 22:54:49'),(20,'SUPER_ADMIN','leave','2026-12-30 22:54:49'),(21,'SUPER_ADMIN','overtime','2026-12-30 22:54:49'),(22,'SUPER_ADMIN','travel','2026-12-30 22:54:49'),(23,'SUPER_ADMIN','payroll','2026-12-30 22:54:49'),(24,'SUPER_ADMIN','performance','2026-12-30 22:54:49'),(25,'SUPER_ADMIN','account','2026-12-30 22:54:49'),(26,'SUPER_ADMIN','system-users','2026-12-30 22:54:49'),(27,'SUPER_ADMIN','system-roles','2026-12-30 22:54:49'),(28,'SUPER_ADMIN','system-pages','2026-12-30 22:54:49'),(29,'SUPER_ADMIN','system-permissions','2026-12-30 22:54:49'),(30,'SUPER_ADMIN','recruitment-requests','2026-12-30 22:54:49'),(31,'SUPER_ADMIN','workflow','2026-12-30 22:54:49'),(32,'SUPER_ADMIN','benefits','2026-12-30 22:54:49'),(33,'SUPER_ADMIN','system-settings','2026-12-30 22:54:49'),(34,'SUPER_ADMIN','notifications','2026-12-30 22:54:49'),(35,'SUPER_ADMIN','system-audit','2026-12-30 22:54:49'),(36,'SUPER_ADMIN','recruitment-candidates','2026-12-30 22:54:49'),(37,'SUPER_ADMIN','training','2026-12-30 22:54:49'),(38,'SUPER_ADMIN','notices','2026-12-30 22:54:49'),(39,'SYSTEM_ADMIN','account','2026-12-30 22:54:49'),(40,'SYSTEM_ADMIN','system-audit','2026-12-30 22:54:49'),(41,'SYSTEM_ADMIN','system-pages','2026-12-30 22:54:49'),(42,'SYSTEM_ADMIN','system-permissions','2026-12-30 22:54:49'),(43,'SYSTEM_ADMIN','system-roles','2026-12-30 22:54:49'),(44,'SYSTEM_ADMIN','system-settings','2026-12-30 22:54:49'),(45,'SYSTEM_ADMIN','system-users','2026-12-30 22:54:49'),(46,'SYSTEM_ADMIN','workspace','2026-12-30 22:54:49'),(47,'HR_ADMIN','account','2026-12-30 22:54:49'),(48,'HR_ADMIN','attendance','2026-12-30 22:54:49'),(49,'HR_ADMIN','benefits','2026-12-30 22:54:49'),(50,'HR_ADMIN','dashboard','2026-12-30 22:54:49'),(51,'HR_ADMIN','employee-detail','2026-12-30 22:54:49'),(52,'HR_ADMIN','hr-contracts','2026-12-30 22:54:49'),(53,'HR_ADMIN','hr-contracts-by-id','2026-12-30 22:54:49'),(54,'HR_ADMIN','hr-departments','2026-12-30 22:54:49'),(55,'HR_ADMIN','hr-employees','2026-12-30 22:54:49'),(56,'HR_ADMIN','hr-movements','2026-12-30 22:54:49'),(57,'HR_ADMIN','hr-movements-by-id','2026-12-30 22:54:49'),(58,'HR_ADMIN','hr-positions','2026-12-30 22:54:49'),(59,'HR_ADMIN','leave','2026-12-30 22:54:49'),(60,'HR_ADMIN','notices','2026-12-30 22:54:49'),(61,'HR_ADMIN','notifications','2026-12-30 22:54:49'),(62,'HR_ADMIN','overtime','2026-12-30 22:54:49'),(63,'HR_ADMIN','performance','2026-12-30 22:54:49'),(64,'HR_ADMIN','performance-cycle-detail','2026-12-30 22:54:49'),(65,'HR_ADMIN','recruitment-candidates','2026-12-30 22:54:49'),(66,'HR_ADMIN','recruitment-candidates-by-id','2026-12-30 22:54:49'),(67,'HR_ADMIN','recruitment-requests','2026-12-30 22:54:49'),(68,'HR_ADMIN','reports','2026-12-30 22:54:49'),(69,'HR_ADMIN','system-settings','2026-12-30 22:54:49'),(70,'HR_ADMIN','training','2026-12-30 22:54:49'),(71,'HR_ADMIN','travel','2026-12-30 22:54:49'),(72,'HR_ADMIN','workflow','2026-12-30 22:54:49'),(73,'HR_ADMIN','workflow-case-detail','2026-12-30 22:54:49'),(74,'HR_ADMIN','workspace','2026-12-30 22:54:49'),(75,'ONBOARDING_CLERK','account','2026-12-30 22:54:49'),(76,'ONBOARDING_CLERK','employee-detail','2026-12-30 22:54:49'),(77,'ONBOARDING_CLERK','hr-employees','2026-12-30 22:54:49'),(78,'ONBOARDING_CLERK','workflow','2026-12-30 22:54:49'),(79,'ONBOARDING_CLERK','workflow-case-detail','2026-12-30 22:54:49'),(80,'ONBOARDING_CLERK','workspace','2026-12-30 22:54:49'),(81,'HR_SPECIALIST','account','2026-12-30 22:54:49'),(82,'HR_SPECIALIST','attendance','2026-12-30 22:54:49'),(83,'HR_SPECIALIST','dashboard','2026-12-30 22:54:49'),(84,'HR_SPECIALIST','employee-detail','2026-12-30 22:54:49'),(85,'HR_SPECIALIST','hr-contracts','2026-12-30 22:54:49'),(86,'HR_SPECIALIST','hr-contracts-by-id','2026-12-30 22:54:49'),(87,'HR_SPECIALIST','hr-departments','2026-12-30 22:54:49'),(88,'HR_SPECIALIST','hr-employees','2026-12-30 22:54:49'),(89,'HR_SPECIALIST','hr-movements','2026-12-30 22:54:49'),(90,'HR_SPECIALIST','hr-movements-by-id','2026-12-30 22:54:49'),(91,'HR_SPECIALIST','hr-positions','2026-12-30 22:54:49'),(92,'HR_SPECIALIST','leave','2026-12-30 22:54:49'),(93,'HR_SPECIALIST','notices','2026-12-30 22:54:49'),(94,'HR_SPECIALIST','notifications','2026-12-30 22:54:49'),(95,'HR_SPECIALIST','overtime','2026-12-30 22:54:49'),(96,'HR_SPECIALIST','reports','2026-12-30 22:54:49'),(97,'HR_SPECIALIST','system-settings','2026-12-30 22:54:49'),(98,'HR_SPECIALIST','travel','2026-12-30 22:54:49'),(99,'HR_SPECIALIST','workspace','2026-12-30 22:54:49'),(100,'RECRUITER','account','2026-12-30 22:54:49'),(101,'RECRUITER','dashboard','2026-12-30 22:54:49'),(102,'RECRUITER','notices','2026-12-30 22:54:49'),(103,'RECRUITER','notifications','2026-12-30 22:54:49'),(104,'RECRUITER','recruitment-candidates','2026-12-30 22:54:49'),(105,'RECRUITER','recruitment-candidates-by-id','2026-12-30 22:54:49'),(106,'RECRUITER','recruitment-requests','2026-12-30 22:54:49'),(107,'RECRUITER','reports','2026-12-30 22:54:49'),(108,'RECRUITER','workflow','2026-12-30 22:54:49'),(109,'RECRUITER','workflow-case-detail','2026-12-30 22:54:49'),(110,'RECRUITER','workspace','2026-12-30 22:54:49'),(111,'PAYROLL_SPECIALIST','account','2026-12-30 22:54:49'),(112,'PAYROLL_SPECIALIST','benefits','2026-12-30 22:54:49'),(113,'PAYROLL_SPECIALIST','dashboard','2026-12-30 22:54:49'),(114,'PAYROLL_SPECIALIST','notifications','2026-12-30 22:54:49'),(115,'PAYROLL_SPECIALIST','payroll','2026-12-30 22:54:49'),(116,'PAYROLL_SPECIALIST','payroll-run-detail','2026-12-30 22:54:49'),(117,'PAYROLL_SPECIALIST','reports','2026-12-30 22:54:49'),(118,'PAYROLL_SPECIALIST','workspace','2026-12-30 22:54:49'),(119,'PAYROLL_APPROVER','account','2026-12-30 22:54:49'),(120,'PAYROLL_APPROVER','dashboard','2026-12-30 22:54:49'),(121,'PAYROLL_APPROVER','notifications','2026-12-30 22:54:49'),(122,'PAYROLL_APPROVER','payroll','2026-12-30 22:54:49'),(123,'PAYROLL_APPROVER','payroll-run-detail','2026-12-30 22:54:49'),(124,'PAYROLL_APPROVER','reports','2026-12-30 22:54:49'),(125,'PAYROLL_APPROVER','workspace','2026-12-30 22:54:49'),(126,'ATTENDANCE_SPECIALIST','account','2026-12-30 22:54:49'),(127,'ATTENDANCE_SPECIALIST','attendance','2026-12-30 22:54:49'),(128,'ATTENDANCE_SPECIALIST','dashboard','2026-12-30 22:54:49'),(129,'ATTENDANCE_SPECIALIST','leave','2026-12-30 22:54:49'),(130,'ATTENDANCE_SPECIALIST','notices','2026-12-30 22:54:49'),(131,'ATTENDANCE_SPECIALIST','notifications','2026-12-30 22:54:49'),(132,'ATTENDANCE_SPECIALIST','overtime','2026-12-30 22:54:49'),(133,'ATTENDANCE_SPECIALIST','reports','2026-12-30 22:54:49'),(134,'ATTENDANCE_SPECIALIST','system-settings','2026-12-30 22:54:49'),(135,'ATTENDANCE_SPECIALIST','travel','2026-12-30 22:54:49'),(136,'ATTENDANCE_SPECIALIST','workspace','2026-12-30 22:54:49'),(137,'LINE_MANAGER','account','2026-12-30 22:54:49'),(138,'LINE_MANAGER','attendance','2026-12-30 22:54:49'),(139,'LINE_MANAGER','dashboard','2026-12-30 22:54:49'),(140,'LINE_MANAGER','employee-detail','2026-12-30 22:54:49'),(141,'LINE_MANAGER','hr-employees','2026-12-30 22:54:49'),(142,'LINE_MANAGER','leave','2026-12-30 22:54:49'),(143,'LINE_MANAGER','notices','2026-12-30 22:54:49'),(144,'LINE_MANAGER','notifications','2026-12-30 22:54:49'),(145,'LINE_MANAGER','overtime','2026-12-30 22:54:49'),(146,'LINE_MANAGER','performance','2026-12-30 22:54:49'),(147,'LINE_MANAGER','performance-cycle-detail','2026-12-30 22:54:49'),(148,'LINE_MANAGER','reports','2026-12-30 22:54:49'),(149,'LINE_MANAGER','training','2026-12-30 22:54:49'),(150,'LINE_MANAGER','travel','2026-12-30 22:54:49'),(151,'LINE_MANAGER','workflow','2026-12-30 22:54:49'),(152,'LINE_MANAGER','workflow-case-detail','2026-12-30 22:54:49'),(153,'LINE_MANAGER','workspace','2026-12-30 22:54:49'),(154,'AUDITOR','account','2026-12-30 22:54:49'),(155,'AUDITOR','dashboard','2026-12-30 22:54:49'),(156,'AUDITOR','notices','2026-12-30 22:54:49'),(157,'AUDITOR','notifications','2026-12-30 22:54:49'),(158,'AUDITOR','reports','2026-12-30 22:54:49'),(159,'AUDITOR','system-audit','2026-12-30 22:54:49'),(160,'AUDITOR','system-pages','2026-12-30 22:54:49'),(161,'AUDITOR','workflow','2026-12-30 22:54:49'),(162,'AUDITOR','workflow-case-detail','2026-12-30 22:54:49'),(163,'AUDITOR','workspace','2026-12-30 22:54:49'),(164,'TRAINING_ADMIN','account','2026-12-30 22:54:49'),(165,'TRAINING_ADMIN','dashboard','2026-12-30 22:54:49'),(166,'TRAINING_ADMIN','notices','2026-12-30 22:54:49'),(167,'TRAINING_ADMIN','notifications','2026-12-30 22:54:49'),(168,'TRAINING_ADMIN','reports','2026-12-30 22:54:49'),(169,'TRAINING_ADMIN','training','2026-12-30 22:54:49'),(170,'TRAINING_ADMIN','workspace','2026-12-30 22:54:49'),(171,'BENEFITS_ADMIN','account','2026-12-30 22:54:49'),(172,'BENEFITS_ADMIN','benefits','2026-12-30 22:54:49'),(173,'BENEFITS_ADMIN','dashboard','2026-12-30 22:54:49'),(174,'BENEFITS_ADMIN','notifications','2026-12-30 22:54:49'),(175,'BENEFITS_ADMIN','reports','2026-12-30 22:54:49'),(176,'BENEFITS_ADMIN','workspace','2026-12-30 22:54:49'),(177,'REPORT_VIEWER','account','2026-12-30 22:54:49'),(178,'REPORT_VIEWER','dashboard','2026-12-30 22:54:49'),(179,'REPORT_VIEWER','notifications','2026-12-30 22:54:49'),(180,'REPORT_VIEWER','reports','2026-12-30 22:54:49'),(181,'REPORT_VIEWER','workspace','2026-12-30 22:54:49');
/*!40000 ALTER TABLE `role_pages` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `role_ui_permissions`
--

DROP TABLE IF EXISTS `role_ui_permissions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `role_ui_permissions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `role_code` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `permission_key` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `operation_key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `role_ui_permission_unique` (`role_code`,`permission_key`,`operation_key`),
  KEY `role_ui_permissions_definition_idx` (`permission_key`,`operation_key`),
  CONSTRAINT `role_ui_permissions_definition_foreign` FOREIGN KEY (`permission_key`, `operation_key`) REFERENCES `iam_ui_permissions` (`permission_key`, `operation_key`) ON DELETE CASCADE,
  CONSTRAINT `role_ui_permissions_role_foreign` FOREIGN KEY (`role_code`) REFERENCES `roles` (`code`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=283 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `role_ui_permissions`
--

LOCK TABLES `role_ui_permissions` WRITE;
/*!40000 ALTER TABLE `role_ui_permissions` DISABLE KEYS */;
INSERT INTO `role_ui_permissions` VALUES (1,'SUPER_ADMIN','benefits.plan','create','2026-12-30 22:54:49'),(2,'SUPER_ADMIN','benefits.plan','delete','2026-12-30 22:54:49'),(3,'SUPER_ADMIN','benefits.plan','read','2026-12-30 22:54:49'),(4,'SUPER_ADMIN','benefits.plan','update','2026-12-30 22:54:49'),(5,'SUPER_ADMIN','payroll.run','approve','2026-12-30 22:54:49'),(6,'SUPER_ADMIN','payroll.run','create','2026-12-30 22:54:49'),(7,'SUPER_ADMIN','payroll.run','publish','2026-12-30 22:54:49'),(8,'SUPER_ADMIN','payroll.run','read','2026-12-30 22:54:49'),(9,'SUPER_ADMIN','payroll.run','update','2026-12-30 22:54:49'),(10,'SUPER_ADMIN','payroll.run.detail','publish','2026-12-30 22:54:49'),(11,'SUPER_ADMIN','payroll.run.detail','read','2026-12-30 22:54:49'),(12,'SUPER_ADMIN','payroll.run.detail','update','2026-12-30 22:54:49'),(13,'SUPER_ADMIN','people.contract','archive','2026-12-30 22:54:49'),(14,'SUPER_ADMIN','people.contract','create','2026-12-30 22:54:49'),(15,'SUPER_ADMIN','people.contract','create_template','2026-12-30 22:54:49'),(16,'SUPER_ADMIN','people.contract','publish_template','2026-12-30 22:54:49'),(17,'SUPER_ADMIN','people.contract','read','2026-12-30 22:54:49'),(18,'SUPER_ADMIN','people.contract','update','2026-12-30 22:54:49'),(19,'SUPER_ADMIN','people.contract.detail','read','2026-12-30 22:54:49'),(20,'SUPER_ADMIN','people.contract.detail','update','2026-12-30 22:54:49'),(21,'SUPER_ADMIN','people.department','create','2026-12-30 22:54:49'),(22,'SUPER_ADMIN','people.department','delete','2026-12-30 22:54:49'),(23,'SUPER_ADMIN','people.department','export','2026-12-30 22:54:49'),(24,'SUPER_ADMIN','people.department','read','2026-12-30 22:54:49'),(25,'SUPER_ADMIN','people.department','update','2026-12-30 22:54:49'),(26,'SUPER_ADMIN','people.employee','create','2026-12-30 22:54:49'),(27,'SUPER_ADMIN','people.employee','delete','2026-12-30 22:54:49'),(28,'SUPER_ADMIN','people.employee','export','2026-12-30 22:54:49'),(29,'SUPER_ADMIN','people.employee','import','2026-12-30 22:54:49'),(30,'SUPER_ADMIN','people.employee','read','2026-12-30 22:54:49'),(31,'SUPER_ADMIN','people.employee','restore','2026-12-30 22:54:49'),(32,'SUPER_ADMIN','people.employee','update','2026-12-30 22:54:49'),(33,'SUPER_ADMIN','people.employee.detail','create','2026-12-30 22:54:49'),(34,'SUPER_ADMIN','people.employee.detail','delete','2026-12-30 22:54:49'),(35,'SUPER_ADMIN','people.employee.detail','read','2026-12-30 22:54:49'),(36,'SUPER_ADMIN','people.employee.detail','update','2026-12-30 22:54:49'),(37,'SUPER_ADMIN','people.movement','approve','2026-12-30 22:54:49'),(38,'SUPER_ADMIN','people.movement','create','2026-12-30 22:54:49'),(39,'SUPER_ADMIN','people.movement','read','2026-12-30 22:54:49'),(40,'SUPER_ADMIN','people.movement','update','2026-12-30 22:54:49'),(41,'SUPER_ADMIN','people.position','create','2026-12-30 22:54:49'),(42,'SUPER_ADMIN','people.position','export','2026-12-30 22:54:49'),(43,'SUPER_ADMIN','people.position','import','2026-12-30 22:54:49'),(44,'SUPER_ADMIN','people.position','read','2026-12-30 22:54:49'),(45,'SUPER_ADMIN','people.position','update','2026-12-30 22:54:49'),(46,'SUPER_ADMIN','platform.audit','export','2026-12-30 22:54:49'),(47,'SUPER_ADMIN','platform.audit','read','2026-12-30 22:54:49'),(48,'SUPER_ADMIN','platform.notice','archive','2026-12-30 22:54:49'),(49,'SUPER_ADMIN','platform.notice','create','2026-12-30 22:54:49'),(50,'SUPER_ADMIN','platform.notice','delete','2026-12-30 22:54:49'),(51,'SUPER_ADMIN','platform.notice','publish','2026-12-30 22:54:49'),(52,'SUPER_ADMIN','platform.notice','read','2026-12-30 22:54:49'),(53,'SUPER_ADMIN','platform.notice','update','2026-12-30 22:54:49'),(54,'SUPER_ADMIN','platform.notification.delivery','create','2026-12-30 22:54:49'),(55,'SUPER_ADMIN','platform.notification.delivery','read','2026-12-30 22:54:49'),(56,'SUPER_ADMIN','platform.notification.delivery','update','2026-12-30 22:54:49'),(57,'SUPER_ADMIN','platform.notification.template','create','2026-12-30 22:54:49'),(58,'SUPER_ADMIN','platform.notification.template','read','2026-12-30 22:54:49'),(59,'SUPER_ADMIN','platform.page-ui-permissions','create','2026-12-30 22:54:49'),(60,'SUPER_ADMIN','platform.page-ui-permissions','delete','2026-12-30 22:54:49'),(61,'SUPER_ADMIN','platform.page-ui-permissions','read','2026-12-30 22:54:49'),(62,'SUPER_ADMIN','platform.page-ui-permissions','update','2026-12-30 22:54:49'),(63,'SUPER_ADMIN','platform.system-pages','create','2026-12-30 22:54:49'),(64,'SUPER_ADMIN','platform.system-pages','deactivate','2026-12-30 22:54:49'),(65,'SUPER_ADMIN','platform.system-pages','publish','2026-12-30 22:54:49'),(66,'SUPER_ADMIN','platform.system-pages','read','2026-12-30 22:54:49'),(67,'SUPER_ADMIN','platform.system-pages','update','2026-12-30 22:54:49'),(68,'SUPER_ADMIN','platform.system-permissions','activate','2026-12-30 22:54:49'),(69,'SUPER_ADMIN','platform.system-permissions','create','2026-12-30 22:54:49'),(70,'SUPER_ADMIN','platform.system-permissions','deactivate','2026-12-30 22:54:49'),(71,'SUPER_ADMIN','platform.system-permissions','delete','2026-12-30 22:54:49'),(72,'SUPER_ADMIN','platform.system-permissions','read','2026-12-30 22:54:49'),(73,'SUPER_ADMIN','platform.system-permissions','update','2026-12-30 22:54:49'),(74,'SUPER_ADMIN','platform.system-roles','activate','2026-12-30 22:54:49'),(75,'SUPER_ADMIN','platform.system-roles','assign','2026-12-30 22:54:49'),(76,'SUPER_ADMIN','platform.system-roles','create','2026-12-30 22:54:49'),(77,'SUPER_ADMIN','platform.system-roles','deactivate','2026-12-30 22:54:49'),(78,'SUPER_ADMIN','platform.system-roles','delete','2026-12-30 22:54:49'),(79,'SUPER_ADMIN','platform.system-roles','read','2026-12-30 22:54:49'),(80,'SUPER_ADMIN','platform.system-roles','update','2026-12-30 22:54:49'),(81,'SUPER_ADMIN','platform.system-users','activate','2026-12-30 22:54:49'),(82,'SUPER_ADMIN','platform.system-users','assign','2026-12-30 22:54:49'),(83,'SUPER_ADMIN','platform.system-users','create','2026-12-30 22:54:49'),(84,'SUPER_ADMIN','platform.system-users','deactivate','2026-12-30 22:54:49'),(85,'SUPER_ADMIN','platform.system-users','read','2026-12-30 22:54:49'),(86,'SUPER_ADMIN','platform.system-users','reset_password','2026-12-30 22:54:49'),(87,'SUPER_ADMIN','platform.system-users','revoke_sessions','2026-12-30 22:54:49'),(88,'SUPER_ADMIN','platform.system-users','update','2026-12-30 22:54:49'),(89,'SUPER_ADMIN','platform.workflow','approve','2026-12-30 22:54:49'),(90,'SUPER_ADMIN','platform.workflow','create','2026-12-30 22:54:49'),(91,'SUPER_ADMIN','platform.workflow','read','2026-12-30 22:54:49'),(92,'SUPER_ADMIN','platform.workflow','review','2026-12-30 22:54:49'),(93,'SUPER_ADMIN','platform.workflow','update','2026-12-30 22:54:49'),(94,'SUPER_ADMIN','reporting.report','export','2026-12-30 22:54:49'),(95,'SUPER_ADMIN','reporting.report','read','2026-12-30 22:54:49'),(96,'SUPER_ADMIN','talent.performance','approve','2026-12-30 22:54:49'),(97,'SUPER_ADMIN','talent.performance','create','2026-12-30 22:54:49'),(98,'SUPER_ADMIN','talent.performance','publish','2026-12-30 22:54:49'),(99,'SUPER_ADMIN','talent.performance','read','2026-12-30 22:54:49'),(100,'SUPER_ADMIN','talent.performance','update','2026-12-30 22:54:49'),(101,'SUPER_ADMIN','talent.recruitment','approve','2026-12-30 22:54:49'),(102,'SUPER_ADMIN','talent.recruitment','create','2026-12-30 22:54:49'),(103,'SUPER_ADMIN','talent.recruitment','read','2026-12-30 22:54:49'),(104,'SUPER_ADMIN','talent.recruitment','update','2026-12-30 22:54:49'),(105,'SUPER_ADMIN','talent.training','create','2026-12-30 22:54:49'),(106,'SUPER_ADMIN','talent.training','delete','2026-12-30 22:54:49'),(107,'SUPER_ADMIN','talent.training','publish','2026-12-30 22:54:49'),(108,'SUPER_ADMIN','talent.training','read','2026-12-30 22:54:49'),(109,'SUPER_ADMIN','talent.training','update','2026-12-30 22:54:49'),(110,'SUPER_ADMIN','time.attendance','create','2026-12-30 22:54:49'),(111,'SUPER_ADMIN','time.attendance','delete','2026-12-30 22:54:49'),(112,'SUPER_ADMIN','time.attendance','export','2026-12-30 22:54:49'),(113,'SUPER_ADMIN','time.attendance','import','2026-12-30 22:54:49'),(114,'SUPER_ADMIN','time.attendance','read','2026-12-30 22:54:49'),(115,'SUPER_ADMIN','time.attendance','update','2026-12-30 22:54:49'),(116,'SUPER_ADMIN','time.leave','approve','2026-12-30 22:54:49'),(117,'SUPER_ADMIN','time.leave','create','2026-12-30 22:54:49'),(118,'SUPER_ADMIN','time.leave','delete','2026-12-30 22:54:49'),(119,'SUPER_ADMIN','time.leave','read','2026-12-30 22:54:49'),(120,'SUPER_ADMIN','time.leave','update','2026-12-30 22:54:49'),(121,'SUPER_ADMIN','time.overtime','approve','2026-12-30 22:54:49'),(122,'SUPER_ADMIN','time.overtime','create','2026-12-30 22:54:49'),(123,'SUPER_ADMIN','time.overtime','read','2026-12-30 22:54:49'),(124,'SUPER_ADMIN','time.overtime','update','2026-12-30 22:54:49'),(125,'SUPER_ADMIN','time.travel','approve','2026-12-30 22:54:49'),(126,'SUPER_ADMIN','time.travel','create','2026-12-30 22:54:49'),(127,'SUPER_ADMIN','time.travel','publish','2026-12-30 22:54:49'),(128,'SUPER_ADMIN','time.travel','read','2026-12-30 22:54:49'),(129,'SUPER_ADMIN','time.travel','update','2026-12-30 22:54:49'),(130,'SYSTEM_ADMIN','platform.system-pages','read','2026-12-30 22:54:49'),(131,'SYSTEM_ADMIN','platform.page-ui-permissions','create','2026-12-30 22:54:49'),(132,'SYSTEM_ADMIN','platform.page-ui-permissions','delete','2026-12-30 22:54:49'),(133,'SYSTEM_ADMIN','platform.page-ui-permissions','read','2026-12-30 22:54:49'),(134,'SYSTEM_ADMIN','platform.page-ui-permissions','update','2026-12-30 22:54:49'),(135,'SYSTEM_ADMIN','platform.system-permissions','read','2026-12-30 22:54:49'),(136,'SYSTEM_ADMIN','platform.system-roles','read','2026-12-30 22:54:49'),(137,'SYSTEM_ADMIN','platform.system-users','read','2026-12-30 22:54:49'),(138,'SYSTEM_ADMIN','platform.audit','export','2026-12-30 22:54:49'),(139,'SYSTEM_ADMIN','platform.audit','read','2026-12-30 22:54:49'),(140,'HR_ADMIN','people.employee','create','2026-12-30 22:54:49'),(141,'HR_ADMIN','people.employee','delete','2026-12-30 22:54:49'),(142,'HR_ADMIN','people.employee','export','2026-12-30 22:54:49'),(143,'HR_ADMIN','people.employee','import','2026-12-30 22:54:49'),(144,'HR_ADMIN','people.employee','read','2026-12-30 22:54:49'),(145,'HR_ADMIN','people.employee','restore','2026-12-30 22:54:49'),(146,'HR_ADMIN','people.employee','update','2026-12-30 22:54:49'),(147,'HR_ADMIN','people.employee.detail','create','2026-12-30 22:54:49'),(148,'HR_ADMIN','people.employee.detail','delete','2026-12-30 22:54:49'),(149,'HR_ADMIN','people.employee.detail','read','2026-12-30 22:54:49'),(150,'HR_ADMIN','people.employee.detail','update','2026-12-30 22:54:49'),(151,'HR_ADMIN','people.department','create','2026-12-30 22:54:49'),(152,'HR_ADMIN','people.department','delete','2026-12-30 22:54:49'),(153,'HR_ADMIN','people.department','export','2026-12-30 22:54:49'),(154,'HR_ADMIN','people.department','read','2026-12-30 22:54:49'),(155,'HR_ADMIN','people.department','update','2026-12-30 22:54:49'),(156,'HR_ADMIN','people.position','create','2026-12-30 22:54:49'),(157,'HR_ADMIN','people.position','export','2026-12-30 22:54:49'),(158,'HR_ADMIN','people.position','import','2026-12-30 22:54:49'),(159,'HR_ADMIN','people.position','read','2026-12-30 22:54:49'),(160,'HR_ADMIN','people.position','update','2026-12-30 22:54:49'),(161,'HR_ADMIN','people.movement','approve','2026-12-30 22:54:49'),(162,'HR_ADMIN','people.movement','create','2026-12-30 22:54:49'),(163,'HR_ADMIN','people.movement','read','2026-12-30 22:54:49'),(164,'HR_ADMIN','people.movement','update','2026-12-30 22:54:49'),(165,'HR_ADMIN','people.contract','archive','2026-12-30 22:54:49'),(166,'HR_ADMIN','people.contract','create','2026-12-30 22:54:49'),(167,'HR_ADMIN','people.contract','create_template','2026-12-30 22:54:49'),(168,'HR_ADMIN','people.contract','publish_template','2026-12-30 22:54:49'),(169,'HR_ADMIN','people.contract','read','2026-12-30 22:54:49'),(170,'HR_ADMIN','people.contract','update','2026-12-30 22:54:49'),(171,'HR_ADMIN','people.contract.detail','read','2026-12-30 22:54:49'),(172,'HR_ADMIN','people.contract.detail','update','2026-12-30 22:54:49'),(173,'HR_ADMIN','time.attendance','create','2026-12-30 22:54:49'),(174,'HR_ADMIN','time.attendance','delete','2026-12-30 22:54:49'),(175,'HR_ADMIN','time.attendance','export','2026-12-30 22:54:49'),(176,'HR_ADMIN','time.attendance','import','2026-12-30 22:54:49'),(177,'HR_ADMIN','time.attendance','read','2026-12-30 22:54:49'),(178,'HR_ADMIN','time.attendance','update','2026-12-30 22:54:49'),(179,'HR_ADMIN','time.leave','approve','2026-12-30 22:54:49'),(180,'HR_ADMIN','time.leave','create','2026-12-30 22:54:49'),(181,'HR_ADMIN','time.leave','delete','2026-12-30 22:54:49'),(182,'HR_ADMIN','time.leave','read','2026-12-30 22:54:49'),(183,'HR_ADMIN','time.leave','update','2026-12-30 22:54:49'),(184,'HR_ADMIN','time.overtime','approve','2026-12-30 22:54:49'),(185,'HR_ADMIN','time.overtime','create','2026-12-30 22:54:49'),(186,'HR_ADMIN','time.overtime','read','2026-12-30 22:54:49'),(187,'HR_ADMIN','time.overtime','update','2026-12-30 22:54:49'),(188,'HR_ADMIN','time.travel','approve','2026-12-30 22:54:49'),(189,'HR_ADMIN','time.travel','create','2026-12-30 22:54:49'),(190,'HR_ADMIN','time.travel','publish','2026-12-30 22:54:49'),(191,'HR_ADMIN','time.travel','read','2026-12-30 22:54:49'),(192,'HR_ADMIN','time.travel','update','2026-12-30 22:54:49'),(193,'HR_ADMIN','talent.performance','approve','2026-12-30 22:54:49'),(194,'HR_ADMIN','talent.performance','create','2026-12-30 22:54:49'),(195,'HR_ADMIN','talent.performance','publish','2026-12-30 22:54:49'),(196,'HR_ADMIN','talent.performance','read','2026-12-30 22:54:49'),(197,'HR_ADMIN','talent.performance','update','2026-12-30 22:54:49'),(198,'HR_ADMIN','talent.recruitment','approve','2026-12-30 22:54:49'),(199,'HR_ADMIN','talent.recruitment','create','2026-12-30 22:54:49'),(200,'HR_ADMIN','talent.recruitment','read','2026-12-30 22:54:49'),(201,'HR_ADMIN','talent.recruitment','update','2026-12-30 22:54:49'),(202,'HR_ADMIN','talent.training','create','2026-12-30 22:54:49'),(203,'HR_ADMIN','talent.training','delete','2026-12-30 22:54:49'),(204,'HR_ADMIN','talent.training','publish','2026-12-30 22:54:49'),(205,'HR_ADMIN','talent.training','read','2026-12-30 22:54:49'),(206,'HR_ADMIN','talent.training','update','2026-12-30 22:54:49'),(207,'HR_ADMIN','payroll.run','read','2026-12-30 22:54:49'),(208,'HR_ADMIN','payroll.run.detail','read','2026-12-30 22:54:49'),(209,'HR_ADMIN','benefits.plan','create','2026-12-30 22:54:49'),(210,'HR_ADMIN','benefits.plan','delete','2026-12-30 22:54:49'),(211,'HR_ADMIN','benefits.plan','read','2026-12-30 22:54:49'),(212,'HR_ADMIN','benefits.plan','update','2026-12-30 22:54:49'),(213,'HR_ADMIN','platform.notice','archive','2026-12-30 22:54:49'),(214,'HR_ADMIN','platform.notice','create','2026-12-30 22:54:49'),(215,'HR_ADMIN','platform.notice','delete','2026-12-30 22:54:49'),(216,'HR_ADMIN','platform.notice','publish','2026-12-30 22:54:49'),(217,'HR_ADMIN','platform.notice','read','2026-12-30 22:54:49'),(218,'HR_ADMIN','platform.notice','update','2026-12-30 22:54:49'),(219,'HR_ADMIN','platform.workflow','approve','2026-12-30 22:54:49'),(220,'HR_ADMIN','platform.workflow','create','2026-12-30 22:54:49'),(221,'HR_ADMIN','platform.workflow','read','2026-12-30 22:54:49'),(222,'HR_ADMIN','platform.workflow','review','2026-12-30 22:54:49'),(223,'HR_ADMIN','platform.workflow','update','2026-12-30 22:54:49'),(224,'HR_ADMIN','reporting.report','export','2026-12-30 22:54:49'),(225,'HR_ADMIN','reporting.report','read','2026-12-30 22:54:49'),(226,'HR_ADMIN','platform.notification.delivery','create','2026-12-30 22:54:49'),(227,'HR_ADMIN','platform.notification.delivery','read','2026-12-30 22:54:49'),(228,'HR_ADMIN','platform.notification.delivery','update','2026-12-30 22:54:49'),(229,'HR_ADMIN','platform.notification.template','create','2026-12-30 22:54:49'),(230,'HR_ADMIN','platform.notification.template','read','2026-12-30 22:54:49'),(231,'ONBOARDING_CLERK','people.employee','read','2026-12-30 22:54:49'),(232,'ONBOARDING_CLERK','people.employee.detail','read','2026-12-30 22:54:49'),(233,'ONBOARDING_CLERK','platform.workflow','read','2026-12-30 22:54:49'),(234,'HR_SPECIALIST','people.employee','import','2026-12-30 22:54:49'),(235,'HR_SPECIALIST','people.employee','read','2026-12-30 22:54:49'),(236,'HR_SPECIALIST','people.employee.detail','read','2026-12-30 22:54:49'),(237,'HR_SPECIALIST','people.department','read','2026-12-30 22:54:49'),(238,'HR_SPECIALIST','people.position','read','2026-12-30 22:54:49'),(239,'HR_SPECIALIST','people.movement','read','2026-12-30 22:54:49'),(240,'HR_SPECIALIST','people.contract','read','2026-12-30 22:54:49'),(241,'HR_SPECIALIST','people.contract.detail','read','2026-12-30 22:54:49'),(242,'HR_SPECIALIST','time.attendance','read','2026-12-30 22:54:49'),(243,'HR_SPECIALIST','time.leave','read','2026-12-30 22:54:49'),(244,'HR_SPECIALIST','time.overtime','read','2026-12-30 22:54:49'),(245,'HR_SPECIALIST','time.travel','read','2026-12-30 22:54:49'),(246,'HR_SPECIALIST','reporting.report','read','2026-12-30 22:54:49'),(247,'RECRUITER','talent.recruitment','read','2026-12-30 22:54:49'),(248,'RECRUITER','reporting.report','read','2026-12-30 22:54:49'),(249,'RECRUITER','platform.workflow','read','2026-12-30 22:54:49'),(250,'PAYROLL_SPECIALIST','payroll.run','read','2026-12-30 22:54:49'),(251,'PAYROLL_SPECIALIST','payroll.run.detail','read','2026-12-30 22:54:49'),(252,'PAYROLL_SPECIALIST','reporting.report','read','2026-12-30 22:54:49'),(253,'PAYROLL_APPROVER','payroll.run','approve','2026-12-30 22:54:49'),(254,'PAYROLL_APPROVER','payroll.run','publish','2026-12-30 22:54:49'),(255,'PAYROLL_APPROVER','payroll.run','read','2026-12-30 22:54:49'),(256,'PAYROLL_APPROVER','payroll.run.detail','publish','2026-12-30 22:54:49'),(257,'PAYROLL_APPROVER','payroll.run.detail','read','2026-12-30 22:54:49'),(258,'PAYROLL_APPROVER','reporting.report','read','2026-12-30 22:54:49'),(259,'ATTENDANCE_SPECIALIST','time.attendance','export','2026-12-30 22:54:49'),(260,'ATTENDANCE_SPECIALIST','time.attendance','read','2026-12-30 22:54:49'),(261,'ATTENDANCE_SPECIALIST','time.leave','read','2026-12-30 22:54:49'),(262,'ATTENDANCE_SPECIALIST','time.overtime','read','2026-12-30 22:54:49'),(263,'ATTENDANCE_SPECIALIST','time.travel','read','2026-12-30 22:54:49'),(264,'ATTENDANCE_SPECIALIST','reporting.report','read','2026-12-30 22:54:49'),(265,'LINE_MANAGER','reporting.report','read','2026-12-30 22:54:49'),(266,'LINE_MANAGER','people.employee','read','2026-12-30 22:54:49'),(267,'LINE_MANAGER','people.employee.detail','read','2026-12-30 22:54:49'),(268,'LINE_MANAGER','time.attendance','read','2026-12-30 22:54:49'),(269,'LINE_MANAGER','time.leave','read','2026-12-30 22:54:49'),(270,'LINE_MANAGER','time.overtime','read','2026-12-30 22:54:49'),(271,'LINE_MANAGER','time.travel','read','2026-12-30 22:54:49'),(272,'LINE_MANAGER','talent.performance','read','2026-12-30 22:54:49'),(273,'LINE_MANAGER','platform.workflow','read','2026-12-30 22:54:49'),(274,'AUDITOR','platform.audit','read','2026-12-30 22:54:49'),(275,'AUDITOR','platform.system-pages','read','2026-12-30 22:54:49'),(276,'AUDITOR','platform.workflow','read','2026-12-30 22:54:49'),(277,'AUDITOR','reporting.report','read','2026-12-30 22:54:49'),(278,'TRAINING_ADMIN','talent.training','read','2026-12-30 22:54:49'),(279,'TRAINING_ADMIN','reporting.report','read','2026-12-30 22:54:49'),(280,'BENEFITS_ADMIN','benefits.plan','read','2026-12-30 22:54:49'),(281,'BENEFITS_ADMIN','reporting.report','read','2026-12-30 22:54:49'),(282,'REPORT_VIEWER','reporting.report','read','2026-12-30 22:54:49');
/*!40000 ALTER TABLE `role_ui_permissions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `roles`
--

DROP TABLE IF EXISTS `roles`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `roles` (
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `owner` bigint unsigned DEFAULT NULL,
  `purpose` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `expires_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `kind` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'NORMAL',
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `expires_at_date` date DEFAULT NULL,
  PRIMARY KEY (`code`),
  KEY `roles_expires_at_index` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `roles`
--

LOCK TABLES `roles` WRITE;
/*!40000 ALTER TABLE `roles` DISABLE KEYS */;
INSERT INTO `roles` VALUES ('ATTENDANCE_SPECIALIST','考勤专员',1,NULL,'处理考勤更正并管理休假账户。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','NORMAL','ACTIVE',NULL),('AUDITOR','审计员',1,NULL,'只读查看审计证据与组织信息。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','NORMAL','ACTIVE',NULL),('BENEFITS_ADMIN','福利管理员',1,NULL,'维护法定基数方案、福利方案、月度变动与福利台账。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','NORMAL','ACTIVE',NULL),('HR_ADMIN','人力资源管理员',1,NULL,'管理人事数据和组织架构，执行人力资源政策。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','NORMAL','ACTIVE',NULL),('HR_SPECIALIST','人事专员',1,NULL,'维护员工资料、任职关系和劳动合同。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','NORMAL','ACTIVE',NULL),('LINE_MANAGER','直属主管',1,NULL,'处理团队审批，查看团队考勤与看板。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','NORMAL','ACTIVE',NULL),('ONBOARDING_CLERK','入职经办人',1,NULL,'在公司范围内登记员工入职、维护员工基本资料并查看本人发起的审批进度。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','NORMAL','ACTIVE',NULL),('PAYROLL_APPROVER','薪资审批人',1,NULL,'复核、审批、发布和关闭薪资批次。准备工作由薪资专员负责。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','NORMAL','ACTIVE',NULL),('PAYROLL_SPECIALIST','薪资专员',1,NULL,'准备薪资批次并读取薪资基础数据。审批与发布由薪资审批人负责。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','NORMAL','ACTIVE',NULL),('RECRUITER','招聘专员',1,NULL,'跟进招聘流程与候选人事项。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','NORMAL','ACTIVE',NULL),('REPORT_VIEWER','报表查看员',1,NULL,'按授权部门范围和字段档位查看并导出报表。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','NORMAL','ACTIVE',NULL),('SUPER_ADMIN','超级管理员',1,NULL,'在法定实体范围内拥有完整管理权限，授权需设定时限并定期复核。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','PROTECTED','ACTIVE',NULL),('SYSTEM_ADMIN','系统管理员',1,NULL,'管理页面、权限、角色、用户、审计与系统设置，普通角色权限需明确授予。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','NORMAL','ACTIVE',NULL),('TRAINING_ADMIN','培训管理员',1,NULL,'管理培训项目、场次、报名、完成记录与报表。',NULL,'2026-12-30 22:54:49','2026-12-30 22:54:49','NORMAL','ACTIVE',NULL);
/*!40000 ALTER TABLE `roles` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `salary_adjustments`
--

DROP TABLE IF EXISTS `salary_adjustments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `salary_adjustments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `effective_from` date NOT NULL,
  `currency` char(3) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CNY',
  `base_salary_cents` bigint unsigned NOT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `case_id` bigint unsigned NOT NULL,
  `compensation_id` bigint unsigned NOT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `salary_adjustments_case_id_unique` (`case_id`),
  KEY `salary_adjustments_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `salary_adjustments`
--

LOCK TABLES `salary_adjustments` WRITE;
/*!40000 ALTER TABLE `salary_adjustments` DISABLE KEYS */;
/*!40000 ALTER TABLE `salary_adjustments` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `sessions`
--

DROP TABLE IF EXISTS `sessions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sessions` (
  `id` char(26) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` bigint unsigned NOT NULL,
  `token_hash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `csrf_hash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mfa_challenge_hash` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mfa_challenge_expires_at` timestamp NULL DEFAULT NULL,
  `ip` varchar(45) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `user_agent` text COLLATE utf8mb4_unicode_ci,
  `mfa_verified` tinyint(1) NOT NULL DEFAULT '0',
  `mfa_verified_until` timestamp NULL DEFAULT NULL,
  `auth_version` bigint unsigned NOT NULL,
  `idle_expires_at` timestamp NOT NULL,
  `absolute_expires_at` timestamp NOT NULL,
  `revoked_at` timestamp NULL DEFAULT NULL,
  `last_seen_at` timestamp NOT NULL,
  `created_at` timestamp NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `sessions_token_hash_unique` (`token_hash`),
  KEY `sessions_user_id_index` (`user_id`),
  KEY `sessions_idle_expires_at_index` (`idle_expires_at`),
  KEY `sessions_absolute_expires_at_index` (`absolute_expires_at`),
  KEY `sessions_revoked_at_index` (`revoked_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `sessions`
--

LOCK TABLES `sessions` WRITE;
/*!40000 ALTER TABLE `sessions` DISABLE KEYS */;
INSERT INTO `sessions` VALUES ('01MB4JRBN4QE91R5ZAJNK679G6',1,'620f846a36b78d40ae2111f7b3073d4eeb4de9d30903ab20a3cdf09490ec7adf','c4d6eb4c062f3d966bd5dde7c1d4e0b7e1ddc9a510cf482d0fccfdde3fb04dab',NULL,NULL,'192.168.144.1','curl/8.21.0',0,NULL,2,'2026-12-30 23:12:45','2026-12-31 06:57:25','2026-12-30 22:57:45','2026-12-30 22:57:45','2026-12-30 22:57:25'),('01MB4K7CD8Y54X3B5GV89QBH9T',1,'73bdfd8277fad08e35f2ff441c5246843bc3c34f39750a0422e49619df26325a','c92e534c0ac6af4e17387a50d48bd1a3b6b3c8367d66b5ce5c286e142989178d',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:21:44','2026-12-31 07:05:37',NULL,'2026-12-30 23:06:44','2026-12-30 23:05:37'),('01MB4KB0GZ6MNY86Y9MSPN5G0J',1,'ba7f53cd3177cfa0b1a9645978bba7fee551707846ee30ae15a1a77bf198fbe7','239c086812deafb4c64461bf6ccfc4e9ce98aa7b7f1d53b74784ce0031370a8e',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:22:49','2026-12-31 07:07:36',NULL,'2026-12-30 23:07:49','2026-12-30 23:07:36'),('01MB4KCGPD7G1C89RNBV8YMHTX',1,'a7b073e7ab8e0934c170ca45076ec2a2ad82f00492bd5125a86e8298245a6196','4f9544cf0bb2620a7a210eb8ba35d15ecacb957d35468fa0a2783b4686fa6640',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:23:27','2026-12-31 07:08:26',NULL,'2026-12-30 23:08:27','2026-12-30 23:08:26'),('01MB4KCJDCNABQPMC0HQ37K0XZ',1,'9fd9b64ac66635525d54059609f449deb30c263ba31a3cea69a4b45ddc1ae241','5a2e4ee902e8a8eff0d542da162ed542508c41cb92c3eb27a9c35d2ed2e905f6',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:23:29','2026-12-31 07:08:27',NULL,'2026-12-30 23:08:29','2026-12-30 23:08:27'),('01MB4KDRSTCNMJY7EMQMYY4FNK',1,'24c3f5ad5f6ba4a1142cf3b50c157ea4ec84a1db4cbcc5745a3a853cba6cbaf1','f51059a568a05c9bc22758f5716f790274a64a9fba0dab7b36f3c98c9cab27fe',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:24:18','2026-12-31 07:09:07',NULL,'2026-12-30 23:09:18','2026-12-30 23:09:07'),('01MB4KE57YKBPCRK5B0KHCW3X5',1,'9c5d68b8d74e2e3f1592c1fe86ed0df8f84646e032ac4e023f3d0fd9d68ba69e','b990a34af346505fcc7181a1bd446a646e2361a1c5bd6aae8d9937fd22266b92',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:24:22','2026-12-31 07:09:19',NULL,'2026-12-30 23:09:22','2026-12-30 23:09:19'),('01MB4KF1YQ0THN4VHW85JRW5WX',3,'2cabe6802a600201fb70b6c2101d6af72c9a88480f46a983c97f222c98733e52','d0af332bed8c97ac1cb0ad09adbb3b9f1dad68ad78a7565d76ab4b2795c3dc39',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:39:50','2026-12-31 11:09:49',NULL,'2026-12-30 23:09:50','2026-12-30 23:09:49'),('01MB4KF470BMC351KFNPKDBTC2',4,'ba633dc19c8777c3ff2139392c857ec465c8b00a553595345a8d16bf6d7734f3','f00f8af799af9cadd46d735adb76a853203ebfa53a2facfaecd4ade70578bd3a',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:39:52','2026-12-31 11:09:51',NULL,'2026-12-30 23:09:52','2026-12-30 23:09:51'),('01MB4KF5BEWXMZR92CKPZ878ZP',5,'093cd3f007933617756b02680af61eb0527e61ed2c44edc88de723783af8ef24','474c714c47a7d12d412d34bf66ec522c67ff1bea5cbad59f4071dcbf3b69a142',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:39:53','2026-12-31 11:09:52',NULL,'2026-12-30 23:09:53','2026-12-30 23:09:52'),('01MB4KF71KEXM0KEB2S61Y0AJW',6,'aea0cac2f78fae2b8788677b4c3800a8086593e2a2fdcbc7fe98e3a75f0c9b16','88cd75a4c1b6279f1f38c33872c44d90e138d9cfd3f68ec0598d41f895ef7376',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:39:55','2026-12-31 11:09:54',NULL,'2026-12-30 23:09:55','2026-12-30 23:09:54'),('01MB4KF8QKYP1TK826HKNGXZNP',7,'9a45e9a90d3d1531e1a33b09c87896973a3e01c2ffc37eb34b0253916ddaad12','6957b7da2db27ec10fc06c2504f1ba98beee2a3ba37545e8d2be40eb8d45ea51',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:39:57','2026-12-31 11:09:56',NULL,'2026-12-30 23:09:57','2026-12-30 23:09:56'),('01MB4KKH7SN444DDFZTT8D61FT',1,'43bbe5e165ea59b25a84d5e7997c7f163b32026e9a6caf2d0b24f45201df9af6','f862c716485e790997200b40d8ba34cdb6f3f69f8f4d605278101aea529953b0',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:27:19','2026-12-31 07:12:16',NULL,'2026-12-30 23:12:19','2026-12-30 23:12:16'),('01MB4KKREN6KG7J6DBPZ4N26BH',1,'efe9dbe0550d5fa9300a266239163bfeea535b10028f2d90d44c1b309733628a','e8c07af5a63b5487e691bc88a78669ad15c38fca72212af7b3b0085b2be0ccec',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:27:29','2026-12-31 07:12:23',NULL,'2026-12-30 23:12:29','2026-12-30 23:12:23'),('01MB4KN8WK5F096PYSX1KQFXRG',1,'40f54dda82125d21fc542ad1f2382576314cd97a6485e4997f2c6e23ec7afa05','11a991b83443f2d84c75853e9fc28b7acf3711819f5fbc366e55183b34dc2cf9',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:28:15','2026-12-31 07:13:13',NULL,'2026-12-30 23:13:15','2026-12-30 23:13:13'),('01MB4KNS93X8E62K22WWG33XVR',1,'41e9c9745f0819316d970b3b66c0bda73c42be953f69e8ba3adbff97524ccf2f','627be604fd1baa72fd61df341e6b08898127a276caad2a73f5b801676b49e18f',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:28:32','2026-12-31 07:13:29',NULL,'2026-12-30 23:13:32','2026-12-30 23:13:29'),('01MB4KPRQ3ZE89D2R5KGZ8KS65',2,'b7f3791481c53441892c43f4576621a3e7ed484a65fb48fff320136fca802f51','70cd717d387d85aba401e0bf329fe23c11e405d42ffbba0ffba74d810f0f5fe9',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:44:04','2026-12-31 11:14:02',NULL,'2026-12-30 23:14:04','2026-12-30 23:14:02'),('01MB4KPV4SFD6CGP9CMZHW40HR',1,'aba59c523653c45c17fa1663c227ca3e4452c5a62ebf959fc9cff8ff7b794c03','4a4b016ff461eb62eb9b03ca543bf346ddfb6fa54ee22b97828a28fc85f4e756',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:29:07','2026-12-31 07:14:04',NULL,'2026-12-30 23:14:07','2026-12-30 23:14:04'),('01MB4KQG3K2ZERP8EZ6F4KA9E7',1,'f70bf53370ec72c09855f55227e846f65cc3131450ca4d271717aa72403989f8','e2ff9e2bd4b44b02b501fbc427cac505ffb81470a5ba2b338c7cf6aafe4bf5f3',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:29:27','2026-12-31 07:14:26',NULL,'2026-12-30 23:14:27','2026-12-30 23:14:26'),('01MB4KQHNZ65Z8T2AZ751B8YT2',2,'d739c4b66c5f82d4d925df14e1c85674a7786c2e903ad67f3940e0ae36331530','9cd056ee619b4c7e6f1c7e58266dd8af44ded15260d00a11f28dec6f72eaf252',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:44:28','2026-12-31 11:14:27',NULL,'2026-12-30 23:14:28','2026-12-30 23:14:27'),('01MB4KRPR91YCT6C27Z0MR8YFA',2,'56b964f5f6c525ef5598ffb88d7bbdc86d9a3450e40c023731354e29ef76a782','f5424bfb38d1c7a94e2938aec29a969f2ff079b01d65565b37fb3287ba132a73',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:45:06','2026-12-31 11:15:05',NULL,'2026-12-30 23:15:06','2026-12-30 23:15:05'),('01MB4KRRHABY5GR67A0BCX7SV9',1,'494fcaf96a5cffb06f2dc6ca2828b765eb328506f4b5389d7a5b3db6dc198250','8ce8e06d34eb175a6a48024a9aa0b53772aaa0aab494263a6c60be2bf24156e4',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:30:10','2026-12-31 07:15:07',NULL,'2026-12-30 23:15:10','2026-12-30 23:15:07'),('01MB4KS639DK0HJSK03S9ED66Q',1,'c83e9530140c4329aa802a577a892c79a5c73e1b54d6ae1b725c5c4730698842','27e350e2dcd9995f554d93b05c18cc60cb4474fb49d82fbc438c477559a2885d',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:30:23','2026-12-31 07:15:21',NULL,'2026-12-30 23:15:23','2026-12-30 23:15:21'),('01MB4KSPNAHR275PNRJBSH6E89',2,'dd69b06ca1fd9f173d79edbc873bbe8281249867f8a3d9f034f6bb30872e5dec','75f5b1717e33082dc385b455b0e6ce0907e014f58757d825025da02cd1fe7779',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:45:40','2026-12-31 11:15:38',NULL,'2026-12-30 23:15:40','2026-12-30 23:15:38'),('01MB4KTZV6026DVAREHY8YN46Q',2,'3f02e0b251c43f14cf3c24feecb4aca06e3a2298cce781689b6b5e8f32dca1a1','897d084e2b303a8f001c9c5466bc97a6ea3fa056ff09a8eb0de551fb99d26ee5',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:46:22','2026-12-31 11:16:20',NULL,'2026-12-30 23:16:22','2026-12-30 23:16:20'),('01MB4KW9XR0BB2JK1JP53PGD0D',1,'c36468a6f0a9bf761bb432048a07cd21a97e91424e35a97dbe03dc2f3e21d70b','6a9cd14f971c8f8216b64341da8b42cd13a0410287b9a078abb43d6eff1cb596',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:32:06','2026-12-31 07:17:03',NULL,'2026-12-30 23:17:06','2026-12-30 23:17:03'),('01MB4KWBPKXNH3MXJNTWP1YFYQ',2,'96c12e4bcdbf74c4666d32fbc3dfacfa389cbf61d44c32d8804b2f886eac0134','2a9a92ee5ef14069c0720377f6027ee127c99bba90014dc515a39ca6f5cc199d',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:47:06','2026-12-31 11:17:05',NULL,'2026-12-30 23:17:06','2026-12-30 23:17:05'),('01MB4KWNVRGRB63F17TZ9JYQVX',1,'908c6a7cf5dd51feabb5bc11dbfe54483ce72ae879b0ccfff3b8738e7d4b862e','91bc7c7d36bd13ffcce2f65999f5c95adfc4315712481ec873034211330d8c5d',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:32:18','2026-12-31 07:17:15',NULL,'2026-12-30 23:17:18','2026-12-30 23:17:15'),('01MB4KY303KYRGTRA8ZD21Y42J',1,'0432b2656354b9307ea5d380eda31537613e9203d2fe65471413c83ff1cba118','0eda3891ff0474bfaa5498906c416242a3792387c11eb2b69eecb363f8add87d',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:33:04','2026-12-31 07:18:01',NULL,'2026-12-30 23:18:04','2026-12-30 23:18:01'),('01MB4KYAN4YCA6NFHQHRSSACGX',1,'e07e5e81f12c953330aa87ca82a498a4d3427f8f13c4f96dc7ec8c0f35fbcbaa','6e5c606ed6f3339d60f14392a2d8371f2b3010ab3eb35e890273aaf3ee39ba4d',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:33:12','2026-12-31 07:18:09',NULL,'2026-12-30 23:18:12','2026-12-30 23:18:09'),('01MB4KYKJK9T4D5H5SZYA0YTF0',1,'cabf40a6636124c248ec8a6372253ee7c0f43a5770685bc7d05456441d828456','04d1b5cc20875e68da54d4cce0d5f50c0c7a02d89845b8829fdc35be1e3db2f5',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:33:20','2026-12-31 07:18:18',NULL,'2026-12-30 23:18:20','2026-12-30 23:18:18'),('01MB4KYPM6KPCJ4R3W7Z0R01NM',2,'f52fd181a48d0aafbb82162b411c0af751b38e66f19eaf8f09c51da65a096bc5','de69591c916fce06ac67e571545ff9ba54b800c5b1abb0371d640ea3b4c32de4',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:48:24','2026-12-31 11:18:22',NULL,'2026-12-30 23:18:24','2026-12-30 23:18:22'),('01MB4KZ2AXSA4GRC127AEYJFBW',2,'32ab2278375d8d93461d9b45bb7a2428db587bb4cb69f2133e23185111c0cb2f','457c5e55d69374d4a77975b17db8f1daba5042a666fbbf4d1535e1b35730ad07',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:48:35','2026-12-31 11:18:34',NULL,'2026-12-30 23:18:35','2026-12-30 23:18:34'),('01MB4M0T3TV36HF6WCSSFQ2GY6',1,'22ef132611ac109de853bd2725bb5754e58d4b57d04fd35f4729dfffc7adb92d','601c0cbfe4bcb325c857e588bb8a2b38214474d26d4dfd2711344b16582d6bbe',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:34:33','2026-12-31 07:19:31',NULL,'2026-12-30 23:19:33','2026-12-30 23:19:31'),('01MB4M0X731V0A0Y9BXV4FT8R8',2,'8fb22dbdb2586db69576cf811af65be41557541c96b666785e3b2d2b3f591d27','ef8f62d5e6bfb42b7c43307728668725ff4d9798727b3eb5d5d2310495699f9b',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:49:36','2026-12-31 11:19:34',NULL,'2026-12-30 23:19:36','2026-12-30 23:19:34'),('01MB4M101DTRTBPZPTM28JAHZZ',3,'17bd9f19334d0b84fc0bc0fbdcea7513d72e79b51fd4c322f4d9d4efafcf302c','9c830ecab536710aea91c9a3bc26feae004e93a0e1122679f6a81c6524e79267',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:49:39','2026-12-31 11:19:37',NULL,'2026-12-30 23:19:39','2026-12-30 23:19:37'),('01MB4M12E4WV0RGV36EGDDBNXF',4,'07893fcb405b4c5c19c21a811f13983d6eecb34beaa09da6bc38a7105d9ae89b','4e16b8a7f2fd59594c80bfbd4c76bb8905381edb7d33985863975dfdc399c9c4',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:49:40','2026-12-31 11:19:39',NULL,'2026-12-30 23:19:40','2026-12-30 23:19:39'),('01MB4M1TK7WEB4FNP9Z4VHDAR2',1,'431a419022b3b2f6905a10a60365fea5a3ef8c1df9decf798bad5eea2490ba49','eda60fb2395112889f311d36a7821d6fac6c7f0aa621038e6c36ee12b6b6a05f',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:35:05','2026-12-31 07:20:04',NULL,'2026-12-30 23:20:05','2026-12-30 23:20:04'),('01MB4M30CYNYST2NFM0VRY70FM',1,'901c5a19ee71374f26f660268305c32bb9e5cccda6ceeec276039969537c7465','6179b50fe9d6875cb446a66a3f325ba3287191d7b94b78a470df689e55757783',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:35:47','2026-12-31 07:20:43',NULL,'2026-12-30 23:20:47','2026-12-30 23:20:43'),('01MB4M31ZF0VEVMK5TWBKJ10AK',2,'21d419fd66d37f5d60deab2fff1605dc7a570122aa316420a494a9707caac905','c87a0617e318b1511b935e9da52f68d1b0045ca5d73a2745f76e781f6de1fecb',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:50:45','2026-12-31 11:20:44',NULL,'2026-12-30 23:20:45','2026-12-30 23:20:44'),('01MB4M3HX7G3EY25RBBJZZZXTF',1,'59c34c8bee632c41d8e6bf3ff9fbd40df082536d1945e6fee90ac29d7534abbd','28954380af7b0e0c90c2afb2e6a53159ebfee8ffb7379b0d07fb4261191de86a',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:36:06','2026-12-31 07:21:01',NULL,'2026-12-30 23:21:06','2026-12-30 23:21:01'),('01MB4M3KRS42DCXTY9FPPNXRG9',2,'e1441c348cf0e91f6254238f5ea649bb8b3854cb5a10c8e86c495b549596fbf8','16b1b2764d7dd3b7ce96562ec8d5551e82c4724eea11ae385c53f8de5b67abb2',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:51:04','2026-12-31 11:21:03',NULL,'2026-12-30 23:21:04','2026-12-30 23:21:03'),('01MB4M411K4YCDN587BRR1DN39',1,'daa5863c00a5458065534d677aae5cbb87e6f8a39b21fd639d3bc4534e170ba7','04ed7e77ccf24ae608e8168a28f8e1180ee79c7c93ea10d31675af5732d5ca1d',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:36:17','2026-12-31 07:21:16',NULL,'2026-12-30 23:21:17','2026-12-30 23:21:16'),('01MB4M54SZF8DJ9E197RYSXCWT',2,'3777cb6f2196b9ee1844f8766347c6c34477858cd27131fb5d591a30d8719f16','04b63fc26ab555b4bbae4c013e5c0549be114ba0adfdfe76e2834d7c32ab9279',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:51:54','2026-12-31 11:21:53',NULL,'2026-12-30 23:21:54','2026-12-30 23:21:53'),('01MB4M56GT9QQN1GY93A3CCDDZ',1,'366bf727abf9344a988107dddd74d0f955e5660bea12c026338dbbe3286a758a','d0ecf87f24f5ee388784752c287c76dd232b659e290feb463bc4b0bd2b232877',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:36:58','2026-12-31 07:21:54',NULL,'2026-12-30 23:21:58','2026-12-30 23:21:54'),('01MB4M5H1W86C9KSGT4NQNQATP',1,'446fb430a8a011ab63b3764777a3525022a12f1dbfc28548b61d993d2784e1a1','458c6d676e1251c8b8951517b2ba17c02f05f85256710f733d28d0e1776425a5',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:37:10','2026-12-31 07:22:05',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:05'),('01MB4M5MAD6WC719DZNEMMG3TF',2,'e4b56e5dc8657165379d5e5cfdedfe5ceb74387fe46a9fc375b88a1d1bfac827','8d05842b2517a4e52242447d08f318e1d918c596ee93e5fcd4feeeda408c85de',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:52:10','2026-12-31 11:22:09',NULL,'2026-12-30 23:22:10','2026-12-30 23:22:09'),('01MB4M64K42JX7QGSZ5GDVWNJ5',1,'be0ef3430b202b02471171204ec662977d29bc7fe62a171ba164f4ce12f38c11','49ae82947465dbc023c228b6b868fb8f568b9738c4618e322d52eb905949253b',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:37:28','2026-12-31 07:22:25',NULL,'2026-12-30 23:22:28','2026-12-30 23:22:25'),('01MB4M79T3S33G68E2SWEW07S0',1,'12cc01e108611816f529a3ff0c243337db69e82c2afdd0d3fa4a67716afdf35b','09ef8973aa0d0fefc722cf8e760649e965c1bfd50a7613b2b8d7e0827a260232',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:38:06','2026-12-31 07:23:03',NULL,'2026-12-30 23:23:06','2026-12-30 23:23:03'),('01MB4M7R3QAG41X806JFEPD9EX',1,'cafef0523e2b73d49a07a98b561cb4824dcdd38eca97cb258522c312f9ee0e9e','be8a8f307b808c23a8de1e7e8dd157af6189ad0b1a091ea8cac5dafdb1aec869',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:38:25','2026-12-31 07:23:18',NULL,'2026-12-30 23:23:25','2026-12-30 23:23:18'),('01MB4M7T0Y4VKAB2S2Q7VARAGZ',2,'d894a3f01412803f216a2e558919f94eca10ff6648394ea57777f049f9d44a95','56392bc557aa923d1fcb109ff229612b8c229bb5a622da10d36f2d6a1ba91911',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-30 23:53:21','2026-12-31 11:23:20',NULL,'2026-12-30 23:23:21','2026-12-30 23:23:20'),('01MB4MENAZ2VS3PRHFCNPM5HTE',1,'572e7a55678d5d5008edb8050675cd265a0fe00beb83c31a8edbcd655878669b','3bc22f318dd0b96b68abe1f582d03e0ff4af2b1af2e3405c8645d888411a22f7',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:42:31','2026-12-31 07:27:05',NULL,'2026-12-30 23:27:31','2026-12-30 23:27:05'),('01MB4MG18RGGYE8CJFB8A7QRMK',1,'ea3c405e05522870faec6845d852ab54b66d4fb69d3eabe47b8aaa3e404d72a4','26f079307abe99bc879a53b3c0c7f40ae490e5f8db5e13f082783d8d788a2be5',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:42:52','2026-12-31 07:27:50',NULL,'2026-12-30 23:27:52','2026-12-30 23:27:50'),('01MB4MHK4FZG2H4CBHW79ZW2EC',1,'970ce8762dafbfb9ccf3a76b55bbe23dc06cb4960df417567f9ea89ce70cd41c','bd1d2a174525186f4869d896de64458dc89dbdcd5619b5f45b938492ceaa5ca2',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:43:44','2026-12-31 07:28:41',NULL,'2026-12-30 23:28:44','2026-12-30 23:28:41'),('01MB4MHWGMWSC4SR5QNQP8JNAN',1,'fc9f43a7136c0bc9462131af2be93ce5ebdc202aaeb97ce020df1a7ff18252d0','cb519ff704cbf1e6550e3bbc60564fabc7b925a4363c5a0c68df7df8cefb7250',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:43:53','2026-12-31 07:28:50',NULL,'2026-12-30 23:28:53','2026-12-30 23:28:50'),('01MB4MJ67NH1GGWBX0CESQ2SWY',1,'c143fcff20991482d2fbdab1ff05be57bd1cb177406a45672885cc78f9f8e95b','7a3533530a3f69669882e129e117be062adb83d943bcb95c01a79ba94d472d74',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:44:07','2026-12-31 07:29:00',NULL,'2026-12-30 23:29:07','2026-12-30 23:29:00'),('01MB4MK0DYTQS8DDMTX0H2208Y',1,'454a544f64d84f165ed58f76381e051b00f06c70a254f022280937469b1b99dc','c852e83c1ae77be4c28d78cdc735d567bbe83a39e7b76b8c6c664a0369d2e92d',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:44:29','2026-12-31 07:29:27',NULL,'2026-12-30 23:29:29','2026-12-30 23:29:27'),('01MB4MKC5ZG8Z7W17ZRAR2AW5E',1,'2bc688ae1ce5099c88a8a1dcad092e8e72741f17bb2f380fd5fb1ec8611c3016','2446f207cc7a7245bf79a25ddb446ebff6e9fc77d51ce5d45e6f69eb604b6dbd',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:44:41','2026-12-31 07:29:39',NULL,'2026-12-30 23:29:41','2026-12-30 23:29:39'),('01MB4MKVQ934H5NKA9DKBMHFXR',1,'a69c2a227fb8dd41a0442dac3f91ce938102bd84de89b9954efe1384230d7453','fbe92ecc08d4788b470b0c08a8c399b02df78b95b44f91a0fd84fa645e6013d1',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:44:56','2026-12-31 07:29:55',NULL,'2026-12-30 23:29:56','2026-12-30 23:29:55'),('01MB4MNNYAYQK8VA9ZMWRX58KZ',1,'f1a091f2e73fd171a3b4a7b947df055f1af66a63178a48ab6595f7b419561f40','768ced82a556ef953d022229f77d69dc8931cf83b9e372eb3ea77dd1dfaf7ce4',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:45:56','2026-12-31 07:30:55',NULL,'2026-12-30 23:30:56','2026-12-30 23:30:55'),('01MB4MQ8VG316V4WM5RE42HZ2R',1,'b9bd6d9c8ca9bcdb2b72a478640c618d5bc4cb72a7b30b52abb2ee4897d2e14a','9b7b22294dac1c0c3a63a2ffce261eb9050f5457e9fcaebe3d6f1aed8d4e89f3',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36',0,NULL,2,'2026-12-30 23:48:12','2026-12-31 07:31:47',NULL,'2026-12-30 23:33:12','2026-12-30 23:31:47'),('01MB4MTFFP6CW146JSF09KGTX6',1,'b35b937eee986d711d1d5787d930d0cd371997795c117872d175a0072e5efb45','8d85da07c4e2263831f73b6ea9c89fa8a7f71560cff1a8ece24e021da7ae7ed1',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-30 23:48:34','2026-12-31 07:33:32',NULL,'2026-12-30 23:33:34','2026-12-30 23:33:32'),('01MB4MTJ6V0JHTZ2S0PM5KBTTG',2,'dade914bf1b97c5e35e436b25f564472a416318d577c5d3d8547b3ef55845a82','48729b8a9ceea9e24745e204c962e5a11988ab916e4aed053f4d7fbfe7192688',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-31 00:03:36','2026-12-31 11:33:35',NULL,'2026-12-30 23:33:36','2026-12-30 23:33:35'),('01MB4MTMH6KSNWRZ8GZ99BPN1Y',3,'31a047fe036ea95b436a94403be30770635b6ceac0f4cb31d09af42911781dfb','5252226c134d7a1c2ea04d5f970f8379849d60f53703fe9d530f57854b966faa',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-31 00:03:38','2026-12-31 11:33:37',NULL,'2026-12-30 23:33:38','2026-12-30 23:33:37'),('01MB4MTP7J233SQP6SASDEATM5',4,'efae7c63bbf3cc1bde8d82cc286bc01d5f7fb0003c09404268a754e501d32923','8b8583d252f8257c2e40aebc1aebfae02eabe259b95a43de48e13b13aeb50d7c',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-31 00:03:39','2026-12-31 11:33:39',NULL,'2026-12-30 23:33:39','2026-12-30 23:33:39'),('01MB4MTQ51RA4FGB3TR0V5XK1W',5,'a4ef7c526ec8963ff6a186275a08dcf90bb137ef65995c772e55c0f284431b14','cfa26cff7f8561dd92f9e8f885f8c65a3f95cad82fd8458354fdabc1c777644d',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-31 00:03:40','2026-12-31 11:33:40',NULL,'2026-12-30 23:33:40','2026-12-30 23:33:40'),('01MB4S04AJ2QSYCYFKAJQH7T9C',1,'f38cb9a2484f409d83384d0e9fcd2ed25e7b2483d6763fd84d1c75f7b02a4512','df1f4643ceee517548fb9143cbd9e81d734466d5654a1ac37ee833c7392f3e64',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-31 01:01:33','2026-12-31 08:46:31',NULL,'2026-12-31 00:46:33','2026-12-31 00:46:31'),('01MB4S1CR8W1S4JM4MQTFP7CEQ',1,'7377e62bc25eb227c2a2cf555af3456792ede3e188be29378a28f8dfe4ae5c5e','071483d6d77329c21383a696c750e390fc4640ea76f4cb83819959334f71fe67',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-31 01:02:15','2026-12-31 08:47:13',NULL,'2026-12-31 00:47:15','2026-12-31 00:47:13'),('01MB4S1T9TX72B1E1N6E7K7WD4',1,'b82984a7cef58af2378ccb5faabbaa354a875b03e9a8c1aa6719419bd25952b2','4c65bcfc80662a41e42fd3d021d6e6a4cd9bc10f342dd267ed3ede37488764e5',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,2,'2026-12-31 01:02:29','2026-12-31 08:47:27',NULL,'2026-12-31 00:47:29','2026-12-31 00:47:27'),('01MB4S1XAC91EVJXN4KTTWN29N',2,'0481accbacc28c831381319595d2a7e9c0868a72ed1149ec5381b9a0a1a71e47','ea9cf7df57e2802cb7571f5465cb1415140e2f082381e1a672ee2c1e66460ef7',NULL,NULL,'192.168.144.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36',0,NULL,1,'2026-12-31 01:17:31','2026-12-31 12:47:30',NULL,'2026-12-31 00:47:31','2026-12-31 00:47:30');
/*!40000 ALTER TABLE `sessions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `shift_assignments`
--

DROP TABLE IF EXISTS `shift_assignments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `shift_assignments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `shift_template_id` bigint unsigned NOT NULL,
  `valid_from` date NOT NULL,
  `valid_to` date NOT NULL,
  `source` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MANUAL',
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `shift_assignments`
--

LOCK TABLES `shift_assignments` WRITE;
/*!40000 ALTER TABLE `shift_assignments` DISABLE KEYS */;
/*!40000 ALTER TABLE `shift_assignments` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `shift_schedules`
--

DROP TABLE IF EXISTS `shift_schedules`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `shift_schedules` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `business_date` date NOT NULL,
  `shift_template_id` bigint unsigned NOT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `shift_schedules_employment_id_business_date_unique` (`employment_id`,`business_date`),
  KEY `shift_schedules_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `shift_schedules`
--

LOCK TABLES `shift_schedules` WRITE;
/*!40000 ALTER TABLE `shift_schedules` DISABLE KEYS */;
/*!40000 ALTER TABLE `shift_schedules` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `shift_templates`
--

DROP TABLE IF EXISTS `shift_templates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `shift_templates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `start_local_time` time NOT NULL,
  `end_local_time` time NOT NULL,
  `crosses_midnight` tinyint(1) NOT NULL DEFAULT '0',
  `break_minutes` smallint unsigned NOT NULL DEFAULT '0',
  `late_grace_minutes` smallint unsigned NOT NULL DEFAULT '0',
  `early_grace_minutes` smallint unsigned NOT NULL DEFAULT '0',
  `standard_hours_decimal` decimal(8,6) NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `valid_from` date NOT NULL,
  `valid_to` date NOT NULL,
  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MANUAL',
  `source_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `recorded_at` timestamp(6) NULL DEFAULT NULL,
  `superseded_at` timestamp(6) NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `shift_templates_code_version_valid_from_unique` (`code`,`version`,`valid_from`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `shift_templates`
--

LOCK TABLES `shift_templates` WRITE;
/*!40000 ALTER TABLE `shift_templates` DISABLE KEYS */;
INSERT INTO `shift_templates` VALUES (1,'STANDARD','标准工作日','09:00:00','18:00:00',0,60,0,0,8.000000,1,'2026-01-01','9999-12-31','INSTALL',NULL,'2026-12-30 22:54:50.000000',NULL,'2026-12-30 22:54:50','2026-12-30 22:54:50');
/*!40000 ALTER TABLE `shift_templates` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `statutory_parameters`
--

DROP TABLE IF EXISTS `statutory_parameters`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `statutory_parameters` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `parameter_set` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `value_decimal` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `value_int` bigint DEFAULT NULL,
  `effective_from` date NOT NULL,
  `effective_to` date NOT NULL DEFAULT '9999-12-31',
  `version` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `approved_by` bigint unsigned NOT NULL,
  `approved_at` datetime(6) NOT NULL,
  `evidence_ref` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `is_demo` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_2a2cd77ba6bbeedf7e1b00da22ad546e` (`parameter_set`,`code`,`version`,`effective_from`)
) ENGINE=InnoDB AUTO_INCREMENT=10 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `statutory_parameters`
--

LOCK TABLES `statutory_parameters` WRITE;
/*!40000 ALTER TABLE `statutory_parameters` DISABLE KEYS */;
INSERT INTO `statutory_parameters` VALUES (1,'TAX','THRESHOLD_CENTS',NULL,500000,'2026-01-01','2027-01-01','DEMO-2026-V1',1,'2026-12-30 22:55:28.000000','DEMO-SYNTHETIC-NOT-LEGAL-ADVICE',1,'2026-12-30 22:55:28.000000','2026-12-30 22:55:28.000000'),(2,'SOCIAL_INSURANCE','MIN_BASE_CENTS',NULL,400000,'2026-01-01','2027-01-01','DEMO-2026-V1',1,'2026-12-30 22:55:28.000000','DEMO-SYNTHETIC-NOT-LEGAL-ADVICE',1,'2026-12-30 22:55:28.000000','2026-12-30 22:55:28.000000'),(3,'SOCIAL_INSURANCE','MAX_BASE_CENTS',NULL,3000000,'2026-01-01','2027-01-01','DEMO-2026-V1',1,'2026-12-30 22:55:28.000000','DEMO-SYNTHETIC-NOT-LEGAL-ADVICE',1,'2026-12-30 22:55:28.000000','2026-12-30 22:55:28.000000'),(4,'SOCIAL_INSURANCE','EMPLOYEE_RATE','8.000000',NULL,'2026-01-01','2027-01-01','DEMO-2026-V1',1,'2026-12-30 22:55:28.000000','DEMO-SYNTHETIC-NOT-LEGAL-ADVICE',1,'2026-12-30 22:55:28.000000','2026-12-30 22:55:28.000000'),(5,'SOCIAL_INSURANCE','EMPLOYER_RATE','16.000000',NULL,'2026-01-01','2027-01-01','DEMO-2026-V1',1,'2026-12-30 22:55:28.000000','DEMO-SYNTHETIC-NOT-LEGAL-ADVICE',1,'2026-12-30 22:55:28.000000','2026-12-30 22:55:28.000000'),(6,'HOUSING_FUND','MIN_BASE_CENTS',NULL,400000,'2026-01-01','2027-01-01','DEMO-2026-V1',1,'2026-12-30 22:55:28.000000','DEMO-SYNTHETIC-NOT-LEGAL-ADVICE',1,'2026-12-30 22:55:28.000000','2026-12-30 22:55:28.000000'),(7,'HOUSING_FUND','MAX_BASE_CENTS',NULL,3000000,'2026-01-01','2027-01-01','DEMO-2026-V1',1,'2026-12-30 22:55:28.000000','DEMO-SYNTHETIC-NOT-LEGAL-ADVICE',1,'2026-12-30 22:55:28.000000','2026-12-30 22:55:28.000000'),(8,'HOUSING_FUND','EMPLOYEE_RATE','7.000000',NULL,'2026-01-01','2027-01-01','DEMO-2026-V1',1,'2026-12-30 22:55:28.000000','DEMO-SYNTHETIC-NOT-LEGAL-ADVICE',1,'2026-12-30 22:55:28.000000','2026-12-30 22:55:28.000000'),(9,'HOUSING_FUND','EMPLOYER_RATE','7.000000',NULL,'2026-01-01','2027-01-01','DEMO-2026-V1',1,'2026-12-30 22:55:28.000000','DEMO-SYNTHETIC-NOT-LEGAL-ADVICE',1,'2026-12-30 22:55:28.000000','2026-12-30 22:55:28.000000');
/*!40000 ALTER TABLE `statutory_parameters` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `stg_assignments`
--

DROP TABLE IF EXISTS `stg_assignments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `stg_assignments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned NOT NULL,
  `source_row_number` int unsigned NOT NULL,
  `row_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `raw_json` json NOT NULL,
  `normalized_json` json DEFAULT NULL,
  `validation_status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `target_id` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `stg_assignments_run_row_unique` (`run_id`,`source_row_number`),
  CONSTRAINT `stg_assignments_run_id_foreign` FOREIGN KEY (`run_id`) REFERENCES `migration_runs` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=13 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `stg_assignments`
--

LOCK TABLES `stg_assignments` WRITE;
/*!40000 ALTER TABLE `stg_assignments` DISABLE KEYS */;
INSERT INTO `stg_assignments` VALUES (1,3,2,'68cbd801930a6d5820436919fc575fb156f84f2871a0b324590937bb0b50259f','{\"org_code\": \"ORG-HQ\", \"valid_to\": \"9999-12-31\", \"is_primary\": \"true\", \"valid_from\": \"2020-01-01\", \"employment_no\": \"E001\", \"position_code\": \"POS-HEAD\", \"manager_employee_no\": \"\"}','{\"org_code\": \"ORG-HQ\", \"valid_to\": \"9999-12-31\", \"is_primary\": true, \"valid_from\": \"2020-01-01\", \"org_unit_id\": 101, \"employment_id\": 1001, \"employment_no\": \"E001\", \"position_code\": \"POS-HEAD\", \"assignment_type\": \"PRIMARY\", \"manager_employee_no\": \"\", \"manager_employment_id\": null}','CREATED',9,'2026-12-30 22:55:22'),(2,3,3,'756b15f832718824141849e2d1330a74ced62366fdfdd071897ecff94b3c64ca','{\"org_code\": \"ORG-HR\", \"valid_to\": \"9999-12-31\", \"is_primary\": \"true\", \"valid_from\": \"2020-02-01\", \"employment_no\": \"E002\", \"position_code\": \"POS-HR-LEAD\", \"manager_employee_no\": \"E001\"}','{\"org_code\": \"ORG-HR\", \"valid_to\": \"9999-12-31\", \"is_primary\": true, \"valid_from\": \"2020-02-01\", \"org_unit_id\": 102, \"employment_id\": 1002, \"employment_no\": \"E002\", \"position_code\": \"POS-HR-LEAD\", \"assignment_type\": \"PRIMARY\", \"manager_employee_no\": \"E001\", \"manager_employment_id\": 1001}','CREATED',10,'2026-12-30 22:55:22'),(3,3,4,'2b0a5005f6fa73abfd812facb90f365de0ac71a953cc52c21b482f5beedbba6a','{\"org_code\": \"ORG-FIN\", \"valid_to\": \"9999-12-31\", \"is_primary\": \"true\", \"valid_from\": \"2020-03-01\", \"employment_no\": \"E003\", \"position_code\": \"POS-FIN-LEAD\", \"manager_employee_no\": \"E001\"}','{\"org_code\": \"ORG-FIN\", \"valid_to\": \"9999-12-31\", \"is_primary\": true, \"valid_from\": \"2020-03-01\", \"org_unit_id\": 103, \"employment_id\": 1003, \"employment_no\": \"E003\", \"position_code\": \"POS-FIN-LEAD\", \"assignment_type\": \"PRIMARY\", \"manager_employee_no\": \"E001\", \"manager_employment_id\": 1001}','CREATED',11,'2026-12-30 22:55:22'),(4,3,5,'dc746a50038046e8d2b44816622d24e8cb57e4114fcf8db81bd07a2b60110e53','{\"org_code\": \"ORG-ENG\", \"valid_to\": \"9999-12-31\", \"is_primary\": \"true\", \"valid_from\": \"2020-04-01\", \"employment_no\": \"E004\", \"position_code\": \"POS-ENG-LEAD\", \"manager_employee_no\": \"E001\"}','{\"org_code\": \"ORG-ENG\", \"valid_to\": \"9999-12-31\", \"is_primary\": true, \"valid_from\": \"2020-04-01\", \"org_unit_id\": 104, \"employment_id\": 1004, \"employment_no\": \"E004\", \"position_code\": \"POS-ENG-LEAD\", \"assignment_type\": \"PRIMARY\", \"manager_employee_no\": \"E001\", \"manager_employment_id\": 1001}','CREATED',12,'2026-12-30 22:55:22'),(5,3,6,'c3211ec2448cd6c70683cea5af7b5bd03616be5662ef6de363cbecd5ff280737','{\"org_code\": \"ORG-PLATFORM\", \"valid_to\": \"9999-12-31\", \"is_primary\": \"true\", \"valid_from\": \"2021-01-01\", \"employment_no\": \"E005\", \"position_code\": \"POS-PLATFORM-LEAD\", \"manager_employee_no\": \"E004\"}','{\"org_code\": \"ORG-PLATFORM\", \"valid_to\": \"9999-12-31\", \"is_primary\": true, \"valid_from\": \"2021-01-01\", \"org_unit_id\": 108, \"employment_id\": 1005, \"employment_no\": \"E005\", \"position_code\": \"POS-PLATFORM-LEAD\", \"assignment_type\": \"PRIMARY\", \"manager_employee_no\": \"E004\", \"manager_employment_id\": 1004}','CREATED',13,'2026-12-30 22:55:22'),(6,3,7,'0275ab25ac36dc80094ebddb810dcf9f202aab2a20e6986fff2e92b0413cb1a9','{\"org_code\": \"ORG-TECH\", \"valid_to\": \"9999-12-31\", \"is_primary\": \"true\", \"valid_from\": \"2021-06-01\", \"employment_no\": \"E006\", \"position_code\": \"POS-ENGINEER\", \"manager_employee_no\": \"E005\"}','{\"org_code\": \"ORG-TECH\", \"valid_to\": \"9999-12-31\", \"is_primary\": true, \"valid_from\": \"2021-06-01\", \"org_unit_id\": 107, \"employment_id\": 1006, \"employment_no\": \"E006\", \"position_code\": \"POS-ENGINEER\", \"assignment_type\": \"PRIMARY\", \"manager_employee_no\": \"E005\", \"manager_employment_id\": 1005}','CREATED',14,'2026-12-30 22:55:22'),(7,3,8,'bf1da57e7985a522fde37097eac4bb9a666b2cfd3a672d4bb4c983582170266b','{\"org_code\": \"ORG-TECH\", \"valid_to\": \"9999-12-31\", \"is_primary\": \"true\", \"valid_from\": \"2022-01-01\", \"employment_no\": \"E007\", \"position_code\": \"POS-ENGINEER\", \"manager_employee_no\": \"E005\"}','{\"org_code\": \"ORG-TECH\", \"valid_to\": \"9999-12-31\", \"is_primary\": true, \"valid_from\": \"2022-01-01\", \"org_unit_id\": 107, \"employment_id\": 1007, \"employment_no\": \"E007\", \"position_code\": \"POS-ENGINEER\", \"assignment_type\": \"PRIMARY\", \"manager_employee_no\": \"E005\", \"manager_employment_id\": 1005}','CREATED',15,'2026-12-30 22:55:22'),(8,3,9,'3b4945714cbe91263ff8024bc5e7155e90712a2eda553c0f1ceded755ae01723','{\"org_code\": \"ORG-SALES\", \"valid_to\": \"9999-12-31\", \"is_primary\": \"true\", \"valid_from\": \"2022-03-01\", \"employment_no\": \"E008\", \"position_code\": \"POS-SALES\", \"manager_employee_no\": \"E001\"}','{\"org_code\": \"ORG-SALES\", \"valid_to\": \"9999-12-31\", \"is_primary\": true, \"valid_from\": \"2022-03-01\", \"org_unit_id\": 105, \"employment_id\": 1008, \"employment_no\": \"E008\", \"position_code\": \"POS-SALES\", \"assignment_type\": \"PRIMARY\", \"manager_employee_no\": \"E001\", \"manager_employment_id\": 1001}','CREATED',16,'2026-12-30 22:55:22'),(9,3,10,'0df62bda81560b348cbd800b4d838933086e737ba318c04e06e76edae61cd6d7','{\"org_code\": \"ORG-SALES\", \"valid_to\": \"9999-12-31\", \"is_primary\": \"true\", \"valid_from\": \"2022-07-01\", \"employment_no\": \"E009\", \"position_code\": \"POS-SALES\", \"manager_employee_no\": \"E001\"}','{\"org_code\": \"ORG-SALES\", \"valid_to\": \"9999-12-31\", \"is_primary\": true, \"valid_from\": \"2022-07-01\", \"org_unit_id\": 105, \"employment_id\": 1009, \"employment_no\": \"E009\", \"position_code\": \"POS-SALES\", \"assignment_type\": \"PRIMARY\", \"manager_employee_no\": \"E001\", \"manager_employment_id\": 1001}','CREATED',17,'2026-12-30 22:55:22'),(10,3,11,'de8fe8066abd17ba9bccab5a4981bf3d54fc140d499751b0494e7b15bff5fb5f','{\"org_code\": \"ORG-OPS\", \"valid_to\": \"9999-12-31\", \"is_primary\": \"true\", \"valid_from\": \"2023-01-01\", \"employment_no\": \"E010\", \"position_code\": \"POS-OPS\", \"manager_employee_no\": \"E001\"}','{\"org_code\": \"ORG-OPS\", \"valid_to\": \"9999-12-31\", \"is_primary\": true, \"valid_from\": \"2023-01-01\", \"org_unit_id\": 106, \"employment_id\": 1010, \"employment_no\": \"E010\", \"position_code\": \"POS-OPS\", \"assignment_type\": \"PRIMARY\", \"manager_employee_no\": \"E001\", \"manager_employment_id\": 1001}','CREATED',18,'2026-12-30 22:55:22'),(11,3,12,'e3fe04d0b7ee56ae67c37dc84d2736cfda1c22fd1bfad1691dfb193be2b5bc17','{\"org_code\": \"ORG-OPS\", \"valid_to\": \"9999-12-31\", \"is_primary\": \"true\", \"valid_from\": \"2023-06-01\", \"employment_no\": \"E011\", \"position_code\": \"POS-OPS\", \"manager_employee_no\": \"E001\"}','{\"org_code\": \"ORG-OPS\", \"valid_to\": \"9999-12-31\", \"is_primary\": true, \"valid_from\": \"2023-06-01\", \"org_unit_id\": 106, \"employment_id\": 1011, \"employment_no\": \"E011\", \"position_code\": \"POS-OPS\", \"assignment_type\": \"PRIMARY\", \"manager_employee_no\": \"E001\", \"manager_employment_id\": 1001}','CREATED',19,'2026-12-30 22:55:22'),(12,3,13,'3a216d8b461c152fbcd63ca325af88383f854037bbf4a68974f14896cd6dd8f7','{\"org_code\": \"ORG-PLATFORM\", \"valid_to\": \"9999-12-31\", \"is_primary\": \"true\", \"valid_from\": \"2025-09-01\", \"employment_no\": \"E012\", \"position_code\": \"POS-ENGINEER\", \"manager_employee_no\": \"E005\"}','{\"org_code\": \"ORG-PLATFORM\", \"valid_to\": \"9999-12-31\", \"is_primary\": true, \"valid_from\": \"2025-09-01\", \"org_unit_id\": 108, \"employment_id\": 1012, \"employment_no\": \"E012\", \"position_code\": \"POS-ENGINEER\", \"assignment_type\": \"PRIMARY\", \"manager_employee_no\": \"E005\", \"manager_employment_id\": 1005}','CREATED',20,'2026-12-30 22:55:22');
/*!40000 ALTER TABLE `stg_assignments` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `stg_leave_openings`
--

DROP TABLE IF EXISTS `stg_leave_openings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `stg_leave_openings` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned NOT NULL,
  `source_row_number` int unsigned NOT NULL,
  `row_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `raw_json` json NOT NULL,
  `normalized_json` json DEFAULT NULL,
  `validation_status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `target_id` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `stg_leave_openings_run_row_unique` (`run_id`,`source_row_number`),
  CONSTRAINT `stg_leave_openings_run_id_foreign` FOREIGN KEY (`run_id`) REFERENCES `migration_runs` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=13 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `stg_leave_openings`
--

LOCK TABLES `stg_leave_openings` WRITE;
/*!40000 ALTER TABLE `stg_leave_openings` DISABLE KEYS */;
INSERT INTO `stg_leave_openings` VALUES (1,5,2,'4af3b249dcec5cd35b12c6e618e7928634f43dc4c5e73b371cec43f0baa37b8b','{\"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"employment_no\": \"E001\", \"quantity_minutes\": \"4800\"}','{\"account\": \"GRANT\", \"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"source_type\": \"MIGRATION_OPENING\", \"effective_on\": \"2026-01-01\", \"business_date\": \"2026-01-01\", \"employment_id\": 1001, \"employment_no\": \"E001\", \"quantity_minutes\": 4800}','CREATED',7,'2026-12-30 22:55:23'),(2,5,3,'1ef32361f66cf70bb99216e27175119abec1476a51ab23529849578b450f5c72','{\"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"employment_no\": \"E002\", \"quantity_minutes\": \"4800\"}','{\"account\": \"GRANT\", \"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"source_type\": \"MIGRATION_OPENING\", \"effective_on\": \"2026-01-01\", \"business_date\": \"2026-01-01\", \"employment_id\": 1002, \"employment_no\": \"E002\", \"quantity_minutes\": 4800}','CREATED',8,'2026-12-30 22:55:23'),(3,5,4,'9352df4adba4e1fd50f3363041ed346d743d4290730eef1068f032c231b18d44','{\"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"employment_no\": \"E003\", \"quantity_minutes\": \"4800\"}','{\"account\": \"GRANT\", \"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"source_type\": \"MIGRATION_OPENING\", \"effective_on\": \"2026-01-01\", \"business_date\": \"2026-01-01\", \"employment_id\": 1003, \"employment_no\": \"E003\", \"quantity_minutes\": 4800}','CREATED',9,'2026-12-30 22:55:23'),(4,5,5,'ad0bcfba32b513af840da562c9d7597714defe737f4277be99b6013e9f2cbe1b','{\"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"employment_no\": \"E004\", \"quantity_minutes\": \"4800\"}','{\"account\": \"GRANT\", \"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"source_type\": \"MIGRATION_OPENING\", \"effective_on\": \"2026-01-01\", \"business_date\": \"2026-01-01\", \"employment_id\": 1004, \"employment_no\": \"E004\", \"quantity_minutes\": 4800}','CREATED',10,'2026-12-30 22:55:23'),(5,5,6,'541b7b01408202d5aafc96b179433eec0421e2dd4bec47fcc532094bf4078685','{\"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"employment_no\": \"E005\", \"quantity_minutes\": \"4800\"}','{\"account\": \"GRANT\", \"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"source_type\": \"MIGRATION_OPENING\", \"effective_on\": \"2026-01-01\", \"business_date\": \"2026-01-01\", \"employment_id\": 1005, \"employment_no\": \"E005\", \"quantity_minutes\": 4800}','CREATED',11,'2026-12-30 22:55:23'),(6,5,7,'933cd97617a3db2311fb7e95abea8b8494ba24a93c673968294703859471e88a','{\"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"employment_no\": \"E006\", \"quantity_minutes\": \"4800\"}','{\"account\": \"GRANT\", \"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"source_type\": \"MIGRATION_OPENING\", \"effective_on\": \"2026-01-01\", \"business_date\": \"2026-01-01\", \"employment_id\": 1006, \"employment_no\": \"E006\", \"quantity_minutes\": 4800}','CREATED',12,'2026-12-30 22:55:23'),(7,5,8,'61f2a2a7444e30c10d144203a06e9b84f7dcbcee4da683b02c85db37cbf6158a','{\"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"employment_no\": \"E007\", \"quantity_minutes\": \"4800\"}','{\"account\": \"GRANT\", \"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"source_type\": \"MIGRATION_OPENING\", \"effective_on\": \"2026-01-01\", \"business_date\": \"2026-01-01\", \"employment_id\": 1007, \"employment_no\": \"E007\", \"quantity_minutes\": 4800}','CREATED',13,'2026-12-30 22:55:23'),(8,5,9,'2e847afa6421951fd65025c6afd9d1fee38141e01f320903aee5195db0673a51','{\"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"employment_no\": \"E008\", \"quantity_minutes\": \"4800\"}','{\"account\": \"GRANT\", \"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"source_type\": \"MIGRATION_OPENING\", \"effective_on\": \"2026-01-01\", \"business_date\": \"2026-01-01\", \"employment_id\": 1008, \"employment_no\": \"E008\", \"quantity_minutes\": 4800}','CREATED',14,'2026-12-30 22:55:23'),(9,5,10,'edb3291bba694bc036b9f9f5f1817d90f0c6abc3024f2f91ad00b7310dd5c1d9','{\"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"employment_no\": \"E009\", \"quantity_minutes\": \"4800\"}','{\"account\": \"GRANT\", \"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"source_type\": \"MIGRATION_OPENING\", \"effective_on\": \"2026-01-01\", \"business_date\": \"2026-01-01\", \"employment_id\": 1009, \"employment_no\": \"E009\", \"quantity_minutes\": 4800}','CREATED',15,'2026-12-30 22:55:23'),(10,5,11,'ed8ee06249fdeded452e1d4efd52a2d50ea331927857e7fadd0672e230b4704d','{\"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"employment_no\": \"E010\", \"quantity_minutes\": \"4800\"}','{\"account\": \"GRANT\", \"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"source_type\": \"MIGRATION_OPENING\", \"effective_on\": \"2026-01-01\", \"business_date\": \"2026-01-01\", \"employment_id\": 1010, \"employment_no\": \"E010\", \"quantity_minutes\": 4800}','CREATED',16,'2026-12-30 22:55:23'),(11,5,12,'b11db4416dcc91d2342e62def56737c213ae073585c85d9458c9f8a39584791f','{\"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"employment_no\": \"E011\", \"quantity_minutes\": \"4800\"}','{\"account\": \"GRANT\", \"leave_type\": \"ANNUAL\", \"expiry_date\": \"2026-01-01\", \"source_type\": \"MIGRATION_OPENING\", \"effective_on\": \"2026-01-01\", \"business_date\": \"2026-01-01\", \"employment_id\": 1011, \"employment_no\": \"E011\", \"quantity_minutes\": 4800}','CREATED',17,'2026-12-30 22:55:23'),(12,5,13,'26c695307e62955bf1279a79d163d05e8d3ec26a146c81aa8ac2564ae9a2f576','{\"leave_type\": \"ANNUAL\", \"expiry_date\": \"2027-03-01\", \"employment_no\": \"E012\", \"quantity_minutes\": \"4800\"}','{\"account\": \"GRANT\", \"leave_type\": \"ANNUAL\", \"expiry_date\": \"2027-03-01\", \"source_type\": \"MIGRATION_OPENING\", \"effective_on\": \"2027-03-01\", \"business_date\": \"2027-03-01\", \"employment_id\": 1012, \"employment_no\": \"E012\", \"quantity_minutes\": 4800}','CREATED',18,'2026-12-30 22:55:23');
/*!40000 ALTER TABLE `stg_leave_openings` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `stg_organizations`
--

DROP TABLE IF EXISTS `stg_organizations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `stg_organizations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned NOT NULL,
  `source_row_number` int unsigned NOT NULL,
  `row_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `raw_json` json NOT NULL,
  `normalized_json` json DEFAULT NULL,
  `validation_status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `target_id` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `stg_organizations_run_row_unique` (`run_id`,`source_row_number`),
  CONSTRAINT `stg_organizations_run_id_foreign` FOREIGN KEY (`run_id`) REFERENCES `migration_runs` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `stg_organizations`
--

LOCK TABLES `stg_organizations` WRITE;
/*!40000 ALTER TABLE `stg_organizations` DISABLE KEYS */;
INSERT INTO `stg_organizations` VALUES (1,1,2,'9c48b042812621ae81a5d5069d33ae91ef3ec6e1a0c35c5ee3aa02cd31a39280','{\"code\": \"ORG-HQ\", \"name\": \"演示总部\", \"type\": \"COMPANY\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2020-01-01\", \"parent_code\": \"\", \"legal_entity_code\": \"DEMO-CN\"}','{\"code\": \"ORG-HQ\", \"name\": \"演示总部\", \"type\": \"COMPANY\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2020-01-01\", \"parent_code\": \"\", \"mapped_org_id\": 101}','SKIPPED',1,'2026-12-30 22:55:22'),(2,1,3,'bcfee9adae8ba8edaf5533a823d36b81f223865caec4f591400b31e90c574721','{\"code\": \"ORG-HR\", \"name\": \"人力资源部\", \"type\": \"DEPARTMENT\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2020-01-01\", \"parent_code\": \"ORG-HQ\", \"legal_entity_code\": \"DEMO-CN\"}','{\"code\": \"ORG-HR\", \"name\": \"人力资源部\", \"type\": \"DEPARTMENT\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2020-01-01\", \"parent_code\": \"ORG-HQ\", \"mapped_org_id\": 102}','CREATED',102,'2026-12-30 22:55:22'),(3,1,4,'157e244f90eb75570485b25b2113e3a2a596111161fb38ecb9072e3f9583af16','{\"code\": \"ORG-FIN\", \"name\": \"财务部\", \"type\": \"DEPARTMENT\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2020-01-01\", \"parent_code\": \"ORG-HQ\", \"legal_entity_code\": \"DEMO-CN\"}','{\"code\": \"ORG-FIN\", \"name\": \"财务部\", \"type\": \"DEPARTMENT\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2020-01-01\", \"parent_code\": \"ORG-HQ\", \"mapped_org_id\": 103}','CREATED',103,'2026-12-30 22:55:22'),(4,1,5,'ff628da51870fc79ede76b777ccd99c5fe35c267ad1b5fe980effde4a51b0285','{\"code\": \"ORG-ENG\", \"name\": \"研发部\", \"type\": \"DEPARTMENT\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2020-01-01\", \"parent_code\": \"ORG-HQ\", \"legal_entity_code\": \"DEMO-CN\"}','{\"code\": \"ORG-ENG\", \"name\": \"研发部\", \"type\": \"DEPARTMENT\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2020-01-01\", \"parent_code\": \"ORG-HQ\", \"mapped_org_id\": 104}','UPDATED',2,'2026-12-30 22:55:22'),(5,1,6,'d25ef4c02efe00c09133d7bc05d5fc3cbf792055d50839d7f79f630f428811a8','{\"code\": \"ORG-SALES\", \"name\": \"销售部\", \"type\": \"DEPARTMENT\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2020-01-01\", \"parent_code\": \"ORG-HQ\", \"legal_entity_code\": \"DEMO-CN\"}','{\"code\": \"ORG-SALES\", \"name\": \"销售部\", \"type\": \"DEPARTMENT\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2020-01-01\", \"parent_code\": \"ORG-HQ\", \"mapped_org_id\": 105}','UPDATED',4,'2026-12-30 22:55:22'),(6,1,7,'e6d394fb67b5d09fa827e8740114c166ae12eaee67a184359fd2481bb105dfa0','{\"code\": \"ORG-OPS\", \"name\": \"运营部\", \"type\": \"DEPARTMENT\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2020-01-01\", \"parent_code\": \"ORG-HQ\", \"legal_entity_code\": \"DEMO-CN\"}','{\"code\": \"ORG-OPS\", \"name\": \"运营部\", \"type\": \"DEPARTMENT\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2020-01-01\", \"parent_code\": \"ORG-HQ\", \"mapped_org_id\": 106}','CREATED',106,'2026-12-30 22:55:22'),(7,1,8,'791f046a6081c8240cbe3441ac5bcf76918344ce5ee062178ab6eba4b68c69a7','{\"code\": \"ORG-TECH\", \"name\": \"技术组\", \"type\": \"TEAM\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2021-01-01\", \"parent_code\": \"ORG-ENG\", \"legal_entity_code\": \"DEMO-CN\"}','{\"code\": \"ORG-TECH\", \"name\": \"技术组\", \"type\": \"TEAM\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2021-01-01\", \"parent_code\": \"ORG-ENG\", \"mapped_org_id\": 107}','CREATED',107,'2026-12-30 22:55:22'),(8,1,9,'2346e2f8254a0f86e37ea2d0b1b98bf0a1d293797a5cf03b70623c3ee2d78ed0','{\"code\": \"ORG-PLATFORM\", \"name\": \"平台组\", \"type\": \"TEAM\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2021-01-01\", \"parent_code\": \"ORG-ENG\", \"legal_entity_code\": \"DEMO-CN\"}','{\"code\": \"ORG-PLATFORM\", \"name\": \"平台组\", \"type\": \"TEAM\", \"valid_to\": \"9999-12-31\", \"valid_from\": \"2021-01-01\", \"parent_code\": \"ORG-ENG\", \"mapped_org_id\": 108}','UPDATED',3,'2026-12-30 22:55:22');
/*!40000 ALTER TABLE `stg_organizations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `stg_payroll_ytd`
--

DROP TABLE IF EXISTS `stg_payroll_ytd`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `stg_payroll_ytd` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned NOT NULL,
  `source_row_number` int unsigned NOT NULL,
  `row_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `raw_json` json NOT NULL,
  `normalized_json` json DEFAULT NULL,
  `validation_status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `target_id` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `stg_payroll_ytd_run_row_unique` (`run_id`,`source_row_number`),
  CONSTRAINT `stg_payroll_ytd_run_id_foreign` FOREIGN KEY (`run_id`) REFERENCES `migration_runs` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=13 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `stg_payroll_ytd`
--

LOCK TABLES `stg_payroll_ytd` WRITE;
/*!40000 ALTER TABLE `stg_payroll_ytd` DISABLE KEYS */;
INSERT INTO `stg_payroll_ytd` VALUES (1,6,2,'e87a7f7ef3a33ae02b632d199f536eb586113a7292859d44a56184907ce7248c','{\"hf\": \"32000\", \"si\": \"64000\", \"net\": \"1054000\", \"gross\": \"1200000\", \"taxable\": \"1200000\", \"tax_year\": \"2026\", \"tax_withheld\": \"50000\", \"employment_no\": \"E001\"}','{\"hf_cents\": 32000, \"si_cents\": 64000, \"tax_year\": 2026, \"net_cents\": 1054000, \"gross_cents\": 1200000, \"source_type\": \"MIGRATION\", \"employment_id\": 1001, \"employment_no\": \"E001\", \"taxable_cents\": 1200000, \"tax_withheld_cents\": 50000}','CREATED',1,'2026-12-30 22:55:23'),(2,6,3,'9be93b7009b8cd59c89d1a08a73d9d43b86804afad7f4b94e698ab64b2dee9aa','{\"hf\": \"27000\", \"si\": \"54000\", \"net\": \"789000\", \"gross\": \"900000\", \"taxable\": \"900000\", \"tax_year\": \"2026\", \"tax_withheld\": \"30000\", \"employment_no\": \"E002\"}','{\"hf_cents\": 27000, \"si_cents\": 54000, \"tax_year\": 2026, \"net_cents\": 789000, \"gross_cents\": 900000, \"source_type\": \"MIGRATION\", \"employment_id\": 1002, \"employment_no\": \"E002\", \"taxable_cents\": 900000, \"tax_withheld_cents\": 30000}','CREATED',2,'2026-12-30 22:55:23'),(3,6,4,'7dfebeb98be06689da8dce87e6081029ce99aa070e014fbf5462235fbbe7e3cc','{\"hf\": \"28500\", \"si\": \"57000\", \"net\": \"832500\", \"gross\": \"950000\", \"taxable\": \"950000\", \"tax_year\": \"2026\", \"tax_withheld\": \"32000\", \"employment_no\": \"E003\"}','{\"hf_cents\": 28500, \"si_cents\": 57000, \"tax_year\": 2026, \"net_cents\": 832500, \"gross_cents\": 950000, \"source_type\": \"MIGRATION\", \"employment_id\": 1003, \"employment_no\": \"E003\", \"taxable_cents\": 950000, \"tax_withheld_cents\": 32000}','CREATED',3,'2026-12-30 22:55:23'),(4,6,5,'4214c2f3f4b7aa0abe2442f46cb596d8250151985b7ff4bfbe45cda29e25c486','{\"hf\": \"33000\", \"si\": \"66000\", \"net\": \"956000\", \"gross\": \"1100000\", \"taxable\": \"1100000\", \"tax_year\": \"2026\", \"tax_withheld\": \"45000\", \"employment_no\": \"E004\"}','{\"hf_cents\": 33000, \"si_cents\": 66000, \"tax_year\": 2026, \"net_cents\": 956000, \"gross_cents\": 1100000, \"source_type\": \"MIGRATION\", \"employment_id\": 1004, \"employment_no\": \"E004\", \"taxable_cents\": 1100000, \"tax_withheld_cents\": 45000}','CREATED',4,'2026-12-30 22:55:23'),(5,6,6,'bbe38ed7418a4d288a820812399c0f97e626726c6a6ba6e444570106b0a872ff','{\"hf\": \"25500\", \"si\": \"51000\", \"net\": \"746500\", \"gross\": \"850000\", \"taxable\": \"850000\", \"tax_year\": \"2026\", \"tax_withheld\": \"27000\", \"employment_no\": \"E005\"}','{\"hf_cents\": 25500, \"si_cents\": 51000, \"tax_year\": 2026, \"net_cents\": 746500, \"gross_cents\": 850000, \"source_type\": \"MIGRATION\", \"employment_id\": 1005, \"employment_no\": \"E005\", \"taxable_cents\": 850000, \"tax_withheld_cents\": 27000}','CREATED',5,'2026-12-30 22:55:23'),(6,6,7,'95a3de54b56e9af0942b13b87b687c88922cfe52766bdb68d84c8b1bc04ce5d1','{\"hf\": \"21000\", \"si\": \"42000\", \"net\": \"619000\", \"gross\": \"700000\", \"taxable\": \"700000\", \"tax_year\": \"2026\", \"tax_withheld\": \"18000\", \"employment_no\": \"E006\"}','{\"hf_cents\": 21000, \"si_cents\": 42000, \"tax_year\": 2026, \"net_cents\": 619000, \"gross_cents\": 700000, \"source_type\": \"MIGRATION\", \"employment_id\": 1006, \"employment_no\": \"E006\", \"taxable_cents\": 700000, \"tax_withheld_cents\": 18000}','CREATED',6,'2026-12-30 22:55:23'),(7,6,8,'7b6e7fd56f6f7734a93632ff90a35f4d3aa26d4e3bd4d0663d6cd3414b8160ef','{\"hf\": \"21600\", \"si\": \"43200\", \"net\": \"636200\", \"gross\": \"720000\", \"taxable\": \"720000\", \"tax_year\": \"2026\", \"tax_withheld\": \"19000\", \"employment_no\": \"E007\"}','{\"hf_cents\": 21600, \"si_cents\": 43200, \"tax_year\": 2026, \"net_cents\": 636200, \"gross_cents\": 720000, \"source_type\": \"MIGRATION\", \"employment_id\": 1007, \"employment_no\": \"E007\", \"taxable_cents\": 720000, \"tax_withheld_cents\": 19000}','CREATED',7,'2026-12-30 22:55:23'),(8,6,9,'5dbdfc10924c60bd43d49737f283aa53d3824700e2c99083a577c4ec0b93100f','{\"hf\": \"22200\", \"si\": \"44400\", \"net\": \"653400\", \"gross\": \"740000\", \"taxable\": \"740000\", \"tax_year\": \"2026\", \"tax_withheld\": \"20000\", \"employment_no\": \"E008\"}','{\"hf_cents\": 22200, \"si_cents\": 44400, \"tax_year\": 2026, \"net_cents\": 653400, \"gross_cents\": 740000, \"source_type\": \"MIGRATION\", \"employment_id\": 1008, \"employment_no\": \"E008\", \"taxable_cents\": 740000, \"tax_withheld_cents\": 20000}','CREATED',8,'2026-12-30 22:55:23'),(9,6,10,'490008a0f14c5deb0bd80e6d998bb8f86f352dae468c3ffab6bb6ad5f32e53f6','{\"hf\": \"22800\", \"si\": \"45600\", \"net\": \"670600\", \"gross\": \"760000\", \"taxable\": \"760000\", \"tax_year\": \"2026\", \"tax_withheld\": \"21000\", \"employment_no\": \"E009\"}','{\"hf_cents\": 22800, \"si_cents\": 45600, \"tax_year\": 2026, \"net_cents\": 670600, \"gross_cents\": 760000, \"source_type\": \"MIGRATION\", \"employment_id\": 1009, \"employment_no\": \"E009\", \"taxable_cents\": 760000, \"tax_withheld_cents\": 21000}','CREATED',9,'2026-12-30 22:55:23'),(10,6,11,'d35758277366497ab5a783a6a7b3d8921c5a780e006e84351880f3d8ee090934','{\"hf\": \"23400\", \"si\": \"46800\", \"net\": \"687800\", \"gross\": \"780000\", \"taxable\": \"780000\", \"tax_year\": \"2026\", \"tax_withheld\": \"22000\", \"employment_no\": \"E010\"}','{\"hf_cents\": 23400, \"si_cents\": 46800, \"tax_year\": 2026, \"net_cents\": 687800, \"gross_cents\": 780000, \"source_type\": \"MIGRATION\", \"employment_id\": 1010, \"employment_no\": \"E010\", \"taxable_cents\": 780000, \"tax_withheld_cents\": 22000}','CREATED',10,'2026-12-30 22:55:23'),(11,6,12,'3fec0401ffd61825b126c80763a94b08a34d03697886aea565a657da5cb1948b','{\"hf\": \"24000\", \"si\": \"48000\", \"net\": \"705000\", \"gross\": \"800000\", \"taxable\": \"800000\", \"tax_year\": \"2026\", \"tax_withheld\": \"23000\", \"employment_no\": \"E011\"}','{\"hf_cents\": 24000, \"si_cents\": 48000, \"tax_year\": 2026, \"net_cents\": 705000, \"gross_cents\": 800000, \"source_type\": \"MIGRATION\", \"employment_id\": 1011, \"employment_no\": \"E011\", \"taxable_cents\": 800000, \"tax_withheld_cents\": 23000}','CREATED',11,'2026-12-30 22:55:23'),(12,6,13,'00905af43e560477578e80830ea1802fc26994fa2dd75c6d5f4992df10339e8a','{\"hf\": \"18000\", \"si\": \"36000\", \"net\": \"531000\", \"gross\": \"600000\", \"taxable\": \"600000\", \"tax_year\": \"2026\", \"tax_withheld\": \"15000\", \"employment_no\": \"E012\"}','{\"hf_cents\": 18000, \"si_cents\": 36000, \"tax_year\": 2026, \"net_cents\": 531000, \"gross_cents\": 600000, \"source_type\": \"MIGRATION\", \"employment_id\": 1012, \"employment_no\": \"E012\", \"taxable_cents\": 600000, \"tax_withheld_cents\": 15000}','CREATED',12,'2026-12-30 22:55:23');
/*!40000 ALTER TABLE `stg_payroll_ytd` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `stg_people`
--

DROP TABLE IF EXISTS `stg_people`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `stg_people` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned NOT NULL,
  `source_row_number` int unsigned NOT NULL,
  `row_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `raw_json` json NOT NULL,
  `normalized_json` json DEFAULT NULL,
  `validation_status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `target_id` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `stg_people_run_row_unique` (`run_id`,`source_row_number`),
  CONSTRAINT `stg_people_run_id_foreign` FOREIGN KEY (`run_id`) REFERENCES `migration_runs` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=13 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `stg_people`
--

LOCK TABLES `stg_people` WRITE;
/*!40000 ALTER TABLE `stg_people` DISABLE KEYS */;
INSERT INTO `stg_people` VALUES (1,2,2,'8cd6475d85ae2206446aef3420d1f900024ce0919d45aef3f7e8cadd9a6690e1','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"hire_date\": \"2020-01-01\", \"id_number\": \"DEMO-ID-0001\", \"birth_date\": \"1985-01-15\", \"legal_name\": \"孙建国\", \"person_key\": \"P001\", \"employee_no\": \"E001\", \"employment_type\": \"FULL_TIME\", \"termination_date\": \"\", \"legal_entity_code\": \"DEMO-CN\"}','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"valid_to\": \"9999-12-31\", \"hire_date\": \"2020-01-01\", \"birth_date\": \"1985-01-15\", \"legal_name\": \"孙建国\", \"person_key\": \"P001\", \"valid_from\": \"2020-01-01\", \"employee_no\": \"E001\", \"id_number_hash\": \"07b048415053ad92d86b9ed5fc136c5ca0cf75fea206f19d740748f70883fc4b\", \"employment_type\": \"FULL_TIME\", \"termination_date\": null, \"id_number_ciphertext\": \"eyJpdiI6IjcwZytsMXN3NUowTVJTMUxrYzZydEE9PSIsInZhbHVlIjoiWXBFODJRQ1dlRUJJQ2plclVQUlREUT09IiwibWFjIjoiMDBjN2FhMWQ0Y2VlNDIwNTFhZTk1ZGFjNzc5ZTQzNzhhNjhlNjUwN2M4NjNjYWM5NThjYTg2MDI4Yzk1YjM0ZSIsInRhZyI6IiJ9\", \"mapped_employment_id\": 1001}','CREATED',1001,'2026-12-30 22:55:22'),(2,2,3,'3d9bb99d34e4c6ecf19862b46fbc26e67edb31ad6a3fe091122c8657fe6fe38f','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"hire_date\": \"2020-02-01\", \"id_number\": \"DEMO-ID-0002\", \"birth_date\": \"1988-02-20\", \"legal_name\": \"周晓梅\", \"person_key\": \"P002\", \"employee_no\": \"E002\", \"employment_type\": \"FULL_TIME\", \"termination_date\": \"\", \"legal_entity_code\": \"DEMO-CN\"}','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"valid_to\": \"9999-12-31\", \"hire_date\": \"2020-02-01\", \"birth_date\": \"1988-02-20\", \"legal_name\": \"周晓梅\", \"person_key\": \"P002\", \"valid_from\": \"2020-02-01\", \"employee_no\": \"E002\", \"id_number_hash\": \"90383fb9f4ca56254dea1e1a6fdb77db063c508b4ecebbdd2fb26a4be30a909a\", \"employment_type\": \"FULL_TIME\", \"termination_date\": null, \"id_number_ciphertext\": \"eyJpdiI6Im5laTFTZHM4RVBPWlpQZWN6dFRqdGc9PSIsInZhbHVlIjoiOEVRRndrT1p2cWVlVk84djNsVHR5dz09IiwibWFjIjoiZjU5MTVkZjI0MTM0MGFlNDEyNmNhYmU0YjYxYzA4NWE5Y2Y0YTM5NTIzNDUyYWIzYzcyYmUxNzZmZDMyMjRiMyIsInRhZyI6IiJ9\", \"mapped_employment_id\": 1002}','CREATED',1002,'2026-12-30 22:55:22'),(3,2,4,'c88be113cc1f56f34459d00db53a26720c19ff781d131b7ffa75ef372e5d2761','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"hire_date\": \"2020-03-01\", \"id_number\": \"DEMO-ID-0003\", \"birth_date\": \"1987-03-10\", \"legal_name\": \"陈志强\", \"person_key\": \"P003\", \"employee_no\": \"E003\", \"employment_type\": \"FULL_TIME\", \"termination_date\": \"\", \"legal_entity_code\": \"DEMO-CN\"}','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"valid_to\": \"9999-12-31\", \"hire_date\": \"2020-03-01\", \"birth_date\": \"1987-03-10\", \"legal_name\": \"陈志强\", \"person_key\": \"P003\", \"valid_from\": \"2020-03-01\", \"employee_no\": \"E003\", \"id_number_hash\": \"5e3c09474d4975a336ece86325f59000e36ae320a1fb05baacd1bbe24231720e\", \"employment_type\": \"FULL_TIME\", \"termination_date\": null, \"id_number_ciphertext\": \"eyJpdiI6IndJenhBeXkvS1ZNblFIUzhjcUpzT0E9PSIsInZhbHVlIjoiMDRkaEJwT2liVDM4bFVod0E0WXEyQT09IiwibWFjIjoiZWUxYzFhZGNhMGI2OGI1YzFiNWZkZTcwMzM5ZTc3NjgxMjI0M2U1Y2NhZTE0ODIyZGFiYzQzMDVkNjRkM2ZjYiIsInRhZyI6IiJ9\", \"mapped_employment_id\": 1003}','CREATED',1003,'2026-12-30 22:55:22'),(4,2,5,'5fdc38b5b91a0f0ed494e8241f53821409c8077db17dde3831f91c84d11bc3b3','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"hire_date\": \"2020-04-01\", \"id_number\": \"DEMO-ID-0004\", \"birth_date\": \"1986-04-05\", \"legal_name\": \"刘雅婷\", \"person_key\": \"P004\", \"employee_no\": \"E004\", \"employment_type\": \"FULL_TIME\", \"termination_date\": \"\", \"legal_entity_code\": \"DEMO-CN\"}','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"valid_to\": \"9999-12-31\", \"hire_date\": \"2020-04-01\", \"birth_date\": \"1986-04-05\", \"legal_name\": \"刘雅婷\", \"person_key\": \"P004\", \"valid_from\": \"2020-04-01\", \"employee_no\": \"E004\", \"id_number_hash\": \"7b707bcd7a7bb17da6e97979c1081dfab22da1975f80af7107d3420f7a690624\", \"employment_type\": \"FULL_TIME\", \"termination_date\": null, \"id_number_ciphertext\": \"eyJpdiI6Ik1kN1Q2K3RUOUQzWkZvVXVaSWNZYXc9PSIsInZhbHVlIjoiYkZ3cDgwckZTeE1iNzhvT1pvQ21pQT09IiwibWFjIjoiZDM3MjMyYzdiMjhmYmY3NjFmODI2MjQ3ZjdjZWMyMmZiNGIwMGJkMjdiMzE5ZjJiNTMzNTdkZTAxODYzZjdhZCIsInRhZyI6IiJ9\", \"mapped_employment_id\": 1004}','CREATED',1004,'2026-12-30 22:55:22'),(5,2,6,'ba62a4e697ddae22447a9bafe5ea1148e19114cc48e048fa24cade3350f8c610','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"hire_date\": \"2021-01-01\", \"id_number\": \"DEMO-ID-0005\", \"birth_date\": \"1990-05-12\", \"legal_name\": \"杨磊\", \"person_key\": \"P005\", \"employee_no\": \"E005\", \"employment_type\": \"FULL_TIME\", \"termination_date\": \"\", \"legal_entity_code\": \"DEMO-CN\"}','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"valid_to\": \"9999-12-31\", \"hire_date\": \"2021-01-01\", \"birth_date\": \"1990-05-12\", \"legal_name\": \"杨磊\", \"person_key\": \"P005\", \"valid_from\": \"2021-01-01\", \"employee_no\": \"E005\", \"id_number_hash\": \"23122a7d5c827f8afaba17d668c27e586ae2496d11a3adca0aca408d17292258\", \"employment_type\": \"FULL_TIME\", \"termination_date\": null, \"id_number_ciphertext\": \"eyJpdiI6IkpVWWFJS2xWT2hGV0lqWjdLZDFEbFE9PSIsInZhbHVlIjoiRjZiRWQ3S2orcjBab3lKdXRnQWt1UT09IiwibWFjIjoiZTNiNGRlMjM3ZDU3ZmY1OTkzMDZlM2NmOGI4NDk1ODQ2ZWUwZjdmNzM3MDg5YzU1NzJlNDBkZjU3OGJmYjY2NSIsInRhZyI6IiJ9\", \"mapped_employment_id\": 1005}','CREATED',1005,'2026-12-30 22:55:22'),(6,2,7,'7ea6a6ce86692ae51f3cdfd4435bfd3eba850a8d1ddd269ac6ec82bb68f28f3c','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"hire_date\": \"2021-06-01\", \"id_number\": \"DEMO-ID-0006\", \"birth_date\": \"1992-06-18\", \"legal_name\": \"黄丽\", \"person_key\": \"P006\", \"employee_no\": \"E006\", \"employment_type\": \"FULL_TIME\", \"termination_date\": \"\", \"legal_entity_code\": \"DEMO-CN\"}','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"valid_to\": \"9999-12-31\", \"hire_date\": \"2021-06-01\", \"birth_date\": \"1992-06-18\", \"legal_name\": \"黄丽\", \"person_key\": \"P006\", \"valid_from\": \"2021-06-01\", \"employee_no\": \"E006\", \"id_number_hash\": \"0966715d34f516d3dafb37dedb6b7173238ec16693276b485b23f69effe82c0c\", \"employment_type\": \"FULL_TIME\", \"termination_date\": null, \"id_number_ciphertext\": \"eyJpdiI6IkNla3dtNVp1WXFvLzByNTAvTVBnQ3c9PSIsInZhbHVlIjoiM0ZTZ1hRYWlwdUZpMUE4aUJRT3lmZz09IiwibWFjIjoiZWY0ODI5NDg1Njc2ZDFiNjgwNmRiNTE1ZTI3YWQ1MjNjNGU4OGI1NThlYWY5YmI3NWY1ZDBkNDg1N2FhMTFiMiIsInRhZyI6IiJ9\", \"mapped_employment_id\": 1006}','CREATED',1006,'2026-12-30 22:55:22'),(7,2,8,'9a14c94258e701027c0062162825c45131f67d5c3930a0c69a0293e54f34d589','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"hire_date\": \"2022-01-01\", \"id_number\": \"DEMO-ID-0007\", \"birth_date\": \"1993-07-22\", \"legal_name\": \"吴昊\", \"person_key\": \"P007\", \"employee_no\": \"E007\", \"employment_type\": \"FULL_TIME\", \"termination_date\": \"\", \"legal_entity_code\": \"DEMO-CN\"}','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"valid_to\": \"9999-12-31\", \"hire_date\": \"2022-01-01\", \"birth_date\": \"1993-07-22\", \"legal_name\": \"吴昊\", \"person_key\": \"P007\", \"valid_from\": \"2022-01-01\", \"employee_no\": \"E007\", \"id_number_hash\": \"0b0ff73c8f9a01e9a8e7c3a522c8247a90404fec55162ba02a78683bec1c18bd\", \"employment_type\": \"FULL_TIME\", \"termination_date\": null, \"id_number_ciphertext\": \"eyJpdiI6InYxS0xsZEk1UjlEWktaNXgxQ3lqNGc9PSIsInZhbHVlIjoidTRuc1pxdnpQSFkwZ3IvbE1qUWR3dz09IiwibWFjIjoiYjRjZThlNGI4MTMyZTZkYTUzMmQ2MjliYTk4MmVmNGJiYTBmZDBkNWNjZWU2NGQ2NzNkYzk0MDUyZDY0MzlmNSIsInRhZyI6IiJ9\", \"mapped_employment_id\": 1007}','CREATED',1007,'2026-12-30 22:55:22'),(8,2,9,'b7d0ae1b77dd7539e8cb646bfedab2f2769bde33eecbc7be8d651e1eb21be7a8','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"hire_date\": \"2022-03-01\", \"id_number\": \"DEMO-ID-0008\", \"birth_date\": \"1991-08-30\", \"legal_name\": \"徐静\", \"person_key\": \"P008\", \"employee_no\": \"E008\", \"employment_type\": \"FULL_TIME\", \"termination_date\": \"\", \"legal_entity_code\": \"DEMO-CN\"}','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"valid_to\": \"9999-12-31\", \"hire_date\": \"2022-03-01\", \"birth_date\": \"1991-08-30\", \"legal_name\": \"徐静\", \"person_key\": \"P008\", \"valid_from\": \"2022-03-01\", \"employee_no\": \"E008\", \"id_number_hash\": \"ec3a1bc719ce3c0ca49dd4c7ea251d9f4fdd7ec085989f319465cc522431b7b9\", \"employment_type\": \"FULL_TIME\", \"termination_date\": null, \"id_number_ciphertext\": \"eyJpdiI6IlFhNFN5QXpGdkticHhsWkRyQjJQREE9PSIsInZhbHVlIjoiaFJHS2VLcTdNNFcvaGtkWGF2anZCUT09IiwibWFjIjoiODZlY2I1YjlmMDRkOTFlNzhlNjNhYjk4NjMyYWI3NDhhZTg5MWNjZmNmYTkzNDUwYTAzMDc1Yjk3Mjk3MDgxNSIsInRhZyI6IiJ9\", \"mapped_employment_id\": 1008}','CREATED',1008,'2026-12-30 22:55:22'),(9,2,10,'9f1ca81accfec445ee871357fe53b0adcd6c691992ae07e08d8bc6592140f021','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"hire_date\": \"2022-07-01\", \"id_number\": \"DEMO-ID-0009\", \"birth_date\": \"1994-09-14\", \"legal_name\": \"马超\", \"person_key\": \"P009\", \"employee_no\": \"E009\", \"employment_type\": \"FULL_TIME\", \"termination_date\": \"\", \"legal_entity_code\": \"DEMO-CN\"}','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"valid_to\": \"9999-12-31\", \"hire_date\": \"2022-07-01\", \"birth_date\": \"1994-09-14\", \"legal_name\": \"马超\", \"person_key\": \"P009\", \"valid_from\": \"2022-07-01\", \"employee_no\": \"E009\", \"id_number_hash\": \"fd64e84ad65547105c14b250e0b14425ed1f09f6e93891383f9fc5a8283d36e9\", \"employment_type\": \"FULL_TIME\", \"termination_date\": null, \"id_number_ciphertext\": \"eyJpdiI6IkhHWFpWU29IdVk1V200UURmQW1vWWc9PSIsInZhbHVlIjoiODN0enJKQmZXVDBzTytwaDZZSXZwQT09IiwibWFjIjoiNDE1M2M2MTllYWI2YWE0MTQ4ZWFlNmYzMDIwZWY2ZTQ3YzE0NjhiMzkzMGEyMmU1M2UwY2NjOTk1M2QwMWFjYiIsInRhZyI6IiJ9\", \"mapped_employment_id\": 1009}','CREATED',1009,'2026-12-30 22:55:22'),(10,2,11,'0cb60acd9760124a0f210d9524035ce65e0e9c96597cac8cff97151065212555','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"hire_date\": \"2023-01-01\", \"id_number\": \"DEMO-ID-0010\", \"birth_date\": \"1995-10-09\", \"legal_name\": \"朱琳\", \"person_key\": \"P010\", \"employee_no\": \"E010\", \"employment_type\": \"FULL_TIME\", \"termination_date\": \"\", \"legal_entity_code\": \"DEMO-CN\"}','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"valid_to\": \"9999-12-31\", \"hire_date\": \"2023-01-01\", \"birth_date\": \"1995-10-09\", \"legal_name\": \"朱琳\", \"person_key\": \"P010\", \"valid_from\": \"2023-01-01\", \"employee_no\": \"E010\", \"id_number_hash\": \"1247cac5342126c1a813248593162fe73181a69380560bca3a6f273f2b9fd40a\", \"employment_type\": \"FULL_TIME\", \"termination_date\": null, \"id_number_ciphertext\": \"eyJpdiI6InRYY29vK1h6dm11amlpOWF0S2QyOEE9PSIsInZhbHVlIjoiODdQVnE1azJRNklzV2dGanI4NTBhZz09IiwibWFjIjoiNjExOTY1YTk2MTk2ZDk2MDAwOTlmYTU3MWQ0NmI1MmE2MmY1MTFlYjM2NmFlYzdmMWFmZWRhMWZkNDQ5M2RmNyIsInRhZyI6IiJ9\", \"mapped_employment_id\": 1010}','CREATED',1010,'2026-12-30 22:55:22'),(11,2,12,'fcfaf0d2fc22f84a63b37563b22a35c27133824b63cc40612a516f7ce7a393dd','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"hire_date\": \"2023-06-01\", \"id_number\": \"DEMO-ID-0011\", \"birth_date\": \"1996-11-25\", \"legal_name\": \"胡军\", \"person_key\": \"P011\", \"employee_no\": \"E011\", \"employment_type\": \"FULL_TIME\", \"termination_date\": \"\", \"legal_entity_code\": \"DEMO-CN\"}','{\"status\": \"ACTIVE\", \"id_type\": \"NATIONAL_ID\", \"valid_to\": \"9999-12-31\", \"hire_date\": \"2023-06-01\", \"birth_date\": \"1996-11-25\", \"legal_name\": \"胡军\", \"person_key\": \"P011\", \"valid_from\": \"2023-06-01\", \"employee_no\": \"E011\", \"id_number_hash\": \"ed34304666899996dfb2b78fd311e7c83bf3b48239bcd962e071560c7f52aa4a\", \"employment_type\": \"FULL_TIME\", \"termination_date\": null, \"id_number_ciphertext\": \"eyJpdiI6IjYwZU8wTG5HU0FzZXBad0szQnMvVkE9PSIsInZhbHVlIjoiUStpUHlGRDdIQ2ZPZitRd096R0EvUT09IiwibWFjIjoiNGQxZWQ1ODllYmVhZjEzZDEzNGU4OTNkMjhhNzFmMWI4MmEwODAwZmIzMzRjYjI0MjI3OWE3MGEyZmQ3MzQyNSIsInRhZyI6IiJ9\", \"mapped_employment_id\": 1011}','CREATED',1011,'2026-12-30 22:55:22'),(12,2,13,'0a74bd7230998324f0645b51abd284cb81aa65847c53a0f891dcb69dc559787b','{\"status\": \"PROBATION\", \"id_type\": \"NATIONAL_ID\", \"hire_date\": \"2025-09-01\", \"id_number\": \"DEMO-ID-0012\", \"birth_date\": \"1999-12-03\", \"legal_name\": \"郭欣\", \"person_key\": \"P012\", \"employee_no\": \"E012\", \"employment_type\": \"FULL_TIME\", \"termination_date\": \"\", \"legal_entity_code\": \"DEMO-CN\"}','{\"status\": \"PROBATION\", \"id_type\": \"NATIONAL_ID\", \"valid_to\": \"9999-12-31\", \"hire_date\": \"2025-09-01\", \"birth_date\": \"1999-12-03\", \"legal_name\": \"郭欣\", \"person_key\": \"P012\", \"valid_from\": \"2025-09-01\", \"employee_no\": \"E012\", \"id_number_hash\": \"66f62b34e53b7e74f0b7706379433be17aeec8b8768f93b3c4130c96608c1e31\", \"employment_type\": \"FULL_TIME\", \"termination_date\": null, \"id_number_ciphertext\": \"eyJpdiI6Imh3WDQyaGtDTVBnK0Q4aUgvR1BOcHc9PSIsInZhbHVlIjoidjQxU0xjL2J5cUNxN0Fjby9HTUczUT09IiwibWFjIjoiOGIyODkxNGNmN2M4YmQ4OTg0NzQzN2Q2ODQzMzBlODQwMGExOGE4OGRkODQ3NTMyNzYzMzY5MWRmNjFhYjQ0NyIsInRhZyI6IiJ9\", \"mapped_employment_id\": 1012}','CREATED',1012,'2026-12-30 22:55:22');
/*!40000 ALTER TABLE `stg_people` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `stg_terms`
--

DROP TABLE IF EXISTS `stg_terms`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `stg_terms` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_id` bigint unsigned NOT NULL,
  `source_row_number` int unsigned NOT NULL,
  `row_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `raw_json` json NOT NULL,
  `normalized_json` json DEFAULT NULL,
  `validation_status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `target_id` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `stg_terms_run_row_unique` (`run_id`,`source_row_number`),
  CONSTRAINT `stg_terms_run_id_foreign` FOREIGN KEY (`run_id`) REFERENCES `migration_runs` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=13 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `stg_terms`
--

LOCK TABLES `stg_terms` WRITE;
/*!40000 ALTER TABLE `stg_terms` DISABLE KEYS */;
INSERT INTO `stg_terms` VALUES (1,4,2,'80d060b2d7b2403919690a44d34b401db39c143a59bda118d61e7e2173fef37e','{\"version\": \"1\", \"end_date\": \"9999-12-31\", \"start_date\": \"2020-01-01\", \"employment_no\": \"E001\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"salary_currency\": \"CNY\", \"base_salary_minor\": \"1200000\", \"probation_end_date\": \"\", \"salary_scheme_code\": \"SAL-EXEC\"}','{\"version\": 1, \"end_date\": \"9999-12-31\", \"start_date\": \"2020-01-01\", \"source_type\": \"MIGRATION\", \"effective_to\": \"9999-12-31\", \"employment_id\": 1001, \"employment_no\": \"E001\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"effective_from\": \"2020-01-01\", \"salary_currency\": \"CNY\", \"base_salary_minor\": 1200000, \"probation_end_date\": null, \"salary_scheme_code\": \"SAL-EXEC\"}','CREATED',7,'2026-12-30 22:55:23'),(2,4,3,'064b11eadd7e12dd6da339a50d6357aa1c887163193839c22f6e2465c5cc5e86','{\"version\": \"1\", \"end_date\": \"9999-12-31\", \"start_date\": \"2020-02-01\", \"employment_no\": \"E002\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"salary_currency\": \"CNY\", \"base_salary_minor\": \"900000\", \"probation_end_date\": \"\", \"salary_scheme_code\": \"SAL-PROF\"}','{\"version\": 1, \"end_date\": \"9999-12-31\", \"start_date\": \"2020-02-01\", \"source_type\": \"MIGRATION\", \"effective_to\": \"9999-12-31\", \"employment_id\": 1002, \"employment_no\": \"E002\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"effective_from\": \"2020-02-01\", \"salary_currency\": \"CNY\", \"base_salary_minor\": 900000, \"probation_end_date\": null, \"salary_scheme_code\": \"SAL-PROF\"}','CREATED',8,'2026-12-30 22:55:23'),(3,4,4,'635f1f84e2b8cb00d10fa26f3f27a1ef3395d532f180fbf0f2633630f8a88038','{\"version\": \"1\", \"end_date\": \"9999-12-31\", \"start_date\": \"2020-03-01\", \"employment_no\": \"E003\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"salary_currency\": \"CNY\", \"base_salary_minor\": \"1100000\", \"probation_end_date\": \"\", \"salary_scheme_code\": \"SAL-PROF\"}','{\"version\": 1, \"end_date\": \"9999-12-31\", \"start_date\": \"2020-03-01\", \"source_type\": \"MIGRATION\", \"effective_to\": \"9999-12-31\", \"employment_id\": 1003, \"employment_no\": \"E003\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"effective_from\": \"2020-03-01\", \"salary_currency\": \"CNY\", \"base_salary_minor\": 1100000, \"probation_end_date\": null, \"salary_scheme_code\": \"SAL-PROF\"}','CREATED',9,'2026-12-30 22:55:23'),(4,4,5,'44e61f064f021de59d183ed5d138af0b268b97c1e490f94c9b8d088de7792268','{\"version\": \"1\", \"end_date\": \"9999-12-31\", \"start_date\": \"2020-04-01\", \"employment_no\": \"E004\", \"work_location\": \"北京\", \"work_schedule\": \"STANDARD\", \"salary_currency\": \"CNY\", \"base_salary_minor\": \"1500000\", \"probation_end_date\": \"\", \"salary_scheme_code\": \"SAL-EXEC\"}','{\"version\": 1, \"end_date\": \"9999-12-31\", \"start_date\": \"2020-04-01\", \"source_type\": \"MIGRATION\", \"effective_to\": \"9999-12-31\", \"employment_id\": 1004, \"employment_no\": \"E004\", \"work_location\": \"北京\", \"work_schedule\": \"STANDARD\", \"effective_from\": \"2020-04-01\", \"salary_currency\": \"CNY\", \"base_salary_minor\": 1500000, \"probation_end_date\": null, \"salary_scheme_code\": \"SAL-EXEC\"}','CREATED',10,'2026-12-30 22:55:23'),(5,4,6,'26fbd7404cf86f1649969fdbd48e1655026856bc4fd5c2cc6601a31ef76f41ff','{\"version\": \"1\", \"end_date\": \"9999-12-31\", \"start_date\": \"2021-01-01\", \"employment_no\": \"E005\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"salary_currency\": \"CNY\", \"base_salary_minor\": \"1000000\", \"probation_end_date\": \"\", \"salary_scheme_code\": \"SAL-PROF\"}','{\"version\": 1, \"end_date\": \"9999-12-31\", \"start_date\": \"2021-01-01\", \"source_type\": \"MIGRATION\", \"effective_to\": \"9999-12-31\", \"employment_id\": 1005, \"employment_no\": \"E005\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"effective_from\": \"2021-01-01\", \"salary_currency\": \"CNY\", \"base_salary_minor\": 1000000, \"probation_end_date\": null, \"salary_scheme_code\": \"SAL-PROF\"}','CREATED',11,'2026-12-30 22:55:23'),(6,4,7,'d6c35495f70fc86f7e36e60705c5c0632143740d4a4d34f806e3447667231b52','{\"version\": \"1\", \"end_date\": \"9999-12-31\", \"start_date\": \"2021-06-01\", \"employment_no\": \"E006\", \"work_location\": \"深圳\", \"work_schedule\": \"STANDARD\", \"salary_currency\": \"CNY\", \"base_salary_minor\": \"800000\", \"probation_end_date\": \"\", \"salary_scheme_code\": \"SAL-STD\"}','{\"version\": 1, \"end_date\": \"9999-12-31\", \"start_date\": \"2021-06-01\", \"source_type\": \"MIGRATION\", \"effective_to\": \"9999-12-31\", \"employment_id\": 1006, \"employment_no\": \"E006\", \"work_location\": \"深圳\", \"work_schedule\": \"STANDARD\", \"effective_from\": \"2021-06-01\", \"salary_currency\": \"CNY\", \"base_salary_minor\": 800000, \"probation_end_date\": null, \"salary_scheme_code\": \"SAL-STD\"}','CREATED',12,'2026-12-30 22:55:23'),(7,4,8,'fc59e4fb6e306e3ef85a96b47d868de45dbcf19fc4d3c62c5362566924d82208','{\"version\": \"1\", \"end_date\": \"9999-12-31\", \"start_date\": \"2022-01-01\", \"employment_no\": \"E007\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"salary_currency\": \"CNY\", \"base_salary_minor\": \"950000\", \"probation_end_date\": \"\", \"salary_scheme_code\": \"SAL-STD\"}','{\"version\": 1, \"end_date\": \"9999-12-31\", \"start_date\": \"2022-01-01\", \"source_type\": \"MIGRATION\", \"effective_to\": \"9999-12-31\", \"employment_id\": 1007, \"employment_no\": \"E007\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"effective_from\": \"2022-01-01\", \"salary_currency\": \"CNY\", \"base_salary_minor\": 950000, \"probation_end_date\": null, \"salary_scheme_code\": \"SAL-STD\"}','CREATED',13,'2026-12-30 22:55:23'),(8,4,9,'96e0e4f585d94d5ed29bc71496dd0b845193096de3bbb5cd191206d5b3f940c7','{\"version\": \"1\", \"end_date\": \"9999-12-31\", \"start_date\": \"2022-03-01\", \"employment_no\": \"E008\", \"work_location\": \"北京\", \"work_schedule\": \"STANDARD\", \"salary_currency\": \"CNY\", \"base_salary_minor\": \"1050000\", \"probation_end_date\": \"\", \"salary_scheme_code\": \"SAL-STD\"}','{\"version\": 1, \"end_date\": \"9999-12-31\", \"start_date\": \"2022-03-01\", \"source_type\": \"MIGRATION\", \"effective_to\": \"9999-12-31\", \"employment_id\": 1008, \"employment_no\": \"E008\", \"work_location\": \"北京\", \"work_schedule\": \"STANDARD\", \"effective_from\": \"2022-03-01\", \"salary_currency\": \"CNY\", \"base_salary_minor\": 1050000, \"probation_end_date\": null, \"salary_scheme_code\": \"SAL-STD\"}','CREATED',14,'2026-12-30 22:55:23'),(9,4,10,'ff7da1fe0fed5684dd5d1fa49b2c5f65dfa2b65ad000e34b290f39b1f0f9172f','{\"version\": \"1\", \"end_date\": \"9999-12-31\", \"start_date\": \"2022-07-01\", \"employment_no\": \"E009\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"salary_currency\": \"CNY\", \"base_salary_minor\": \"880000\", \"probation_end_date\": \"\", \"salary_scheme_code\": \"SAL-STD\"}','{\"version\": 1, \"end_date\": \"9999-12-31\", \"start_date\": \"2022-07-01\", \"source_type\": \"MIGRATION\", \"effective_to\": \"9999-12-31\", \"employment_id\": 1009, \"employment_no\": \"E009\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"effective_from\": \"2022-07-01\", \"salary_currency\": \"CNY\", \"base_salary_minor\": 880000, \"probation_end_date\": null, \"salary_scheme_code\": \"SAL-STD\"}','CREATED',15,'2026-12-30 22:55:23'),(10,4,11,'115e5a3dbe1692b4d452412e2f6d63e673b3ad702adffd2905c25a4ebc85f71c','{\"version\": \"1\", \"end_date\": \"9999-12-31\", \"start_date\": \"2023-01-01\", \"employment_no\": \"E010\", \"work_location\": \"深圳\", \"work_schedule\": \"STANDARD\", \"salary_currency\": \"CNY\", \"base_salary_minor\": \"1300000\", \"probation_end_date\": \"\", \"salary_scheme_code\": \"SAL-STD\"}','{\"version\": 1, \"end_date\": \"9999-12-31\", \"start_date\": \"2023-01-01\", \"source_type\": \"MIGRATION\", \"effective_to\": \"9999-12-31\", \"employment_id\": 1010, \"employment_no\": \"E010\", \"work_location\": \"深圳\", \"work_schedule\": \"STANDARD\", \"effective_from\": \"2023-01-01\", \"salary_currency\": \"CNY\", \"base_salary_minor\": 1300000, \"probation_end_date\": null, \"salary_scheme_code\": \"SAL-STD\"}','CREATED',16,'2026-12-30 22:55:23'),(11,4,12,'37ac16d98b2e3f1c4441bee3e0b2dba9e5f7f0126d8c90cf8bd279fb5177bc56','{\"version\": \"1\", \"end_date\": \"9999-12-31\", \"start_date\": \"2023-06-01\", \"employment_no\": \"E011\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"salary_currency\": \"CNY\", \"base_salary_minor\": \"980000\", \"probation_end_date\": \"\", \"salary_scheme_code\": \"SAL-STD\"}','{\"version\": 1, \"end_date\": \"9999-12-31\", \"start_date\": \"2023-06-01\", \"source_type\": \"MIGRATION\", \"effective_to\": \"9999-12-31\", \"employment_id\": 1011, \"employment_no\": \"E011\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"effective_from\": \"2023-06-01\", \"salary_currency\": \"CNY\", \"base_salary_minor\": 980000, \"probation_end_date\": null, \"salary_scheme_code\": \"SAL-STD\"}','CREATED',17,'2026-12-30 22:55:23'),(12,4,13,'9b69f2d2f7873b3e128780fef5643fac24ea0dd20b796e44cebdc1edfc952f2d','{\"version\": \"1\", \"end_date\": \"9999-12-31\", \"start_date\": \"2025-09-01\", \"employment_no\": \"E012\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"salary_currency\": \"CNY\", \"base_salary_minor\": \"760000\", \"probation_end_date\": \"2026-03-01\", \"salary_scheme_code\": \"SAL-STD\"}','{\"version\": 1, \"end_date\": \"9999-12-31\", \"start_date\": \"2025-09-01\", \"source_type\": \"MIGRATION\", \"effective_to\": \"9999-12-31\", \"employment_id\": 1012, \"employment_no\": \"E012\", \"work_location\": \"上海\", \"work_schedule\": \"STANDARD\", \"effective_from\": \"2025-09-01\", \"salary_currency\": \"CNY\", \"base_salary_minor\": 760000, \"probation_end_date\": \"2026-03-01\", \"salary_scheme_code\": \"SAL-STD\"}','CREATED',18,'2026-12-30 22:55:23');
/*!40000 ALTER TABLE `stg_terms` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `sys_dictionaries`
--

DROP TABLE IF EXISTS `sys_dictionaries`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sys_dictionaries` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `label` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sort_order` int unsigned NOT NULL DEFAULT '0',
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `sys_dictionaries_type_code_unique` (`type`,`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `sys_dictionaries`
--

LOCK TABLES `sys_dictionaries` WRITE;
/*!40000 ALTER TABLE `sys_dictionaries` DISABLE KEYS */;
/*!40000 ALTER TABLE `sys_dictionaries` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `sys_parameters`
--

DROP TABLE IF EXISTS `sys_parameters`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sys_parameters` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `key` varchar(96) COLLATE utf8mb4_unicode_ci NOT NULL,
  `value_json` json NOT NULL,
  `scope` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'TENANT',
  `sensitive` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `sys_parameters_key_scope_unique` (`key`,`scope`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `sys_parameters`
--

LOCK TABLES `sys_parameters` WRITE;
/*!40000 ALTER TABLE `sys_parameters` DISABLE KEYS */;
/*!40000 ALTER TABLE `sys_parameters` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `talent_pool_tags`
--

DROP TABLE IF EXISTS `talent_pool_tags`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `talent_pool_tags` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `candidate_id` bigint unsigned NOT NULL,
  `tag` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `retention_until` date DEFAULT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `talent_pool_tags_candidate_id_tag_unique` (`candidate_id`,`tag`),
  KEY `talent_pool_tags_candidate_id_index` (`candidate_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `talent_pool_tags`
--

LOCK TABLES `talent_pool_tags` WRITE;
/*!40000 ALTER TABLE `talent_pool_tags` DISABLE KEYS */;
/*!40000 ALTER TABLE `talent_pool_tags` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `tax_brackets`
--

DROP TABLE IF EXISTS `tax_brackets`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `tax_brackets` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `parameter_set_id` bigint unsigned NOT NULL,
  `lower_bound_cents` bigint NOT NULL,
  `upper_bound_cents` bigint DEFAULT NULL,
  `rate_bps` int unsigned NOT NULL,
  `quick_deduction_cents` bigint NOT NULL DEFAULT '0',
  `created_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `tax_bracket_order_idx` (`parameter_set_id`,`lower_bound_cents`),
  KEY `tax_brackets_parameter_set_id_index` (`parameter_set_id`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `tax_brackets`
--

LOCK TABLES `tax_brackets` WRITE;
/*!40000 ALTER TABLE `tax_brackets` DISABLE KEYS */;
INSERT INTO `tax_brackets` VALUES (1,1,0,1000000,3,0,'2026-12-30 22:55:28.000000'),(2,1,1000000,3000000,10,70000,'2026-12-30 22:55:28.000000'),(3,1,3000000,NULL,20,370000,'2026-12-30 22:55:28.000000');
/*!40000 ALTER TABLE `tax_brackets` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `time_payroll_fact_rows`
--

DROP TABLE IF EXISTS `time_payroll_fact_rows`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `time_payroll_fact_rows` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `fact_version_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `business_date` date NOT NULL,
  `range_start` date DEFAULT NULL,
  `range_end` date DEFAULT NULL,
  `scheduled_minutes` int unsigned NOT NULL DEFAULT '0',
  `worked_minutes` int unsigned NOT NULL DEFAULT '0',
  `paid_leave_minutes` int unsigned NOT NULL DEFAULT '0',
  `partial_leave_minutes` int unsigned NOT NULL DEFAULT '0',
  `unpaid_leave_minutes` int unsigned NOT NULL DEFAULT '0',
  `overtime_pay_minutes` int unsigned NOT NULL DEFAULT '0',
  `overtime_timeoff_minutes` int unsigned NOT NULL DEFAULT '0',
  `travel_minutes` int unsigned NOT NULL DEFAULT '0',
  `leave_type_id` bigint unsigned DEFAULT NULL,
  `leave_policy_version_id` bigint unsigned DEFAULT NULL,
  `overtime_category` varchar(24) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `travel_mode` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `source_type` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_id` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_revision` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `approval_status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `recorded_at` timestamp(6) NOT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `time_payroll_fact_row_source_unique` (`fact_version_id`,`employment_id`,`business_date`,`source_type`,`source_id`),
  KEY `time_payroll_fact_employment_day_idx` (`fact_version_id`,`employment_id`,`business_date`),
  KEY `time_payroll_fact_rows_fact_version_id_index` (`fact_version_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `time_payroll_fact_rows`
--

LOCK TABLES `time_payroll_fact_rows` WRITE;
/*!40000 ALTER TABLE `time_payroll_fact_rows` DISABLE KEYS */;
/*!40000 ALTER TABLE `time_payroll_fact_rows` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `time_payroll_fact_versions`
--

DROP TABLE IF EXISTS `time_payroll_fact_versions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `time_payroll_fact_versions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `period` varchar(7) COLLATE utf8mb4_unicode_ci NOT NULL,
  `version` int unsigned NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'OPEN',
  `source_hash` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `exception_count` int unsigned NOT NULL DEFAULT '0',
  `precheck_json` json DEFAULT NULL,
  `generated_at` timestamp(6) NOT NULL,
  `closed_at` timestamp(6) NULL DEFAULT NULL,
  `closed_by` bigint unsigned DEFAULT NULL,
  `reopened_at` timestamp(6) NULL DEFAULT NULL,
  `reopened_by` bigint unsigned DEFAULT NULL,
  `reopen_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reopened_from_version_id` bigint unsigned DEFAULT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `time_payroll_fact_version_unique` (`period`,`version`),
  KEY `time_payroll_fact_period_status_idx` (`period`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `time_payroll_fact_versions`
--

LOCK TABLES `time_payroll_fact_versions` WRITE;
/*!40000 ALTER TABLE `time_payroll_fact_versions` DISABLE KEYS */;
/*!40000 ALTER TABLE `time_payroll_fact_versions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `time_period_locks`
--

DROP TABLE IF EXISTS `time_period_locks`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `time_period_locks` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `month` varchar(7) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `time_period_locks_month_unique` (`month`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `time_period_locks`
--

LOCK TABLES `time_period_locks` WRITE;
/*!40000 ALTER TABLE `time_period_locks` DISABLE KEYS */;
INSERT INTO `time_period_locks` VALUES (1,'2026-01','2026-12-30 22:55:18.000000','2026-12-30 22:55:18.000000');
/*!40000 ALTER TABLE `time_period_locks` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `timeoff_ledger_entries`
--

DROP TABLE IF EXISTS `timeoff_ledger_entries`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `timeoff_ledger_entries` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `overtime_settlement_id` bigint unsigned DEFAULT NULL,
  `entry_type` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `quantity_minutes` int NOT NULL,
  `effective_on` date NOT NULL,
  `reason` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_by` bigint unsigned NOT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` datetime(6) NOT NULL,
  `updated_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `timeoff_ledger_entries_overtime_settlement_id_unique` (`overtime_settlement_id`),
  KEY `timeoff_ledger_balance_lookup` (`employment_id`,`effective_on`),
  KEY `timeoff_ledger_entries_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `timeoff_ledger_entries`
--

LOCK TABLES `timeoff_ledger_entries` WRITE;
/*!40000 ALTER TABLE `timeoff_ledger_entries` DISABLE KEYS */;
/*!40000 ALTER TABLE `timeoff_ledger_entries` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `training_checkins`
--

DROP TABLE IF EXISTS `training_checkins`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `training_checkins` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `session_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `checked_in_at` timestamp NOT NULL,
  `checked_out_at` timestamp NULL DEFAULT NULL,
  `recorded_by` bigint unsigned DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `training_checkins_session_id_employment_id_unique` (`session_id`,`employment_id`),
  KEY `training_checkins_session_id_index` (`session_id`),
  KEY `training_checkins_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `training_checkins`
--

LOCK TABLES `training_checkins` WRITE;
/*!40000 ALTER TABLE `training_checkins` DISABLE KEYS */;
/*!40000 ALTER TABLE `training_checkins` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `training_courses`
--

DROP TABLE IF EXISTS `training_courses`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `training_courses` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `plan_id` bigint unsigned DEFAULT NULL,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `instructor` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `delivery_mode` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ONSITE',
  `duration_minutes` int unsigned NOT NULL DEFAULT '0',
  `cost_cents` bigint unsigned NOT NULL DEFAULT '0',
  `currency` varchar(3) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CNY',
  `materials` text COLLATE utf8mb4_unicode_ci,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `training_courses_code_unique` (`code`),
  KEY `training_courses_plan_id_index` (`plan_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `training_courses`
--

LOCK TABLES `training_courses` WRITE;
/*!40000 ALTER TABLE `training_courses` DISABLE KEYS */;
/*!40000 ALTER TABLE `training_courses` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `training_enrollments`
--

DROP TABLE IF EXISTS `training_enrollments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `training_enrollments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `session_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ENROLLED',
  `attended` tinyint(1) NOT NULL DEFAULT '0',
  `completion_result` varchar(24) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `score` smallint unsigned DEFAULT NULL,
  `completed_at` timestamp NULL DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `training_enrollments_session_id_employment_id_unique` (`session_id`,`employment_id`),
  KEY `training_enrollments_session_id_index` (`session_id`),
  KEY `training_enrollments_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `training_enrollments`
--

LOCK TABLES `training_enrollments` WRITE;
/*!40000 ALTER TABLE `training_enrollments` DISABLE KEYS */;
/*!40000 ALTER TABLE `training_enrollments` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `training_exam_attempts`
--

DROP TABLE IF EXISTS `training_exam_attempts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `training_exam_attempts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `exam_id` bigint unsigned NOT NULL,
  `session_id` bigint unsigned DEFAULT NULL,
  `enrollment_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `attempt_no` int unsigned NOT NULL,
  `score` smallint unsigned NOT NULL,
  `passed` tinyint(1) NOT NULL,
  `answers_json` json DEFAULT NULL,
  `source_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `submitted_at` datetime(6) NOT NULL,
  `recorded_by` bigint unsigned NOT NULL,
  `created_at` datetime(6) NOT NULL,
  `updated_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `training_exam_attempt_unique` (`exam_id`,`enrollment_id`,`attempt_no`),
  KEY `training_exam_attempts_exam_id_index` (`exam_id`),
  KEY `training_exam_attempts_session_id_index` (`session_id`),
  KEY `training_exam_attempts_enrollment_id_index` (`enrollment_id`),
  KEY `training_exam_attempts_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `training_exam_attempts`
--

LOCK TABLES `training_exam_attempts` WRITE;
/*!40000 ALTER TABLE `training_exam_attempts` DISABLE KEYS */;
/*!40000 ALTER TABLE `training_exam_attempts` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `training_exams`
--

DROP TABLE IF EXISTS `training_exams`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `training_exams` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `course_id` bigint unsigned DEFAULT NULL,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1',
  `passing_score` smallint unsigned NOT NULL,
  `max_score` smallint unsigned NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `published_at` datetime(6) DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `session_id` bigint unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `training_exams_code_version_unique` (`code`,`version`),
  KEY `training_exams_course_id_index` (`course_id`),
  KEY `training_exams_session_id_index` (`session_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `training_exams`
--

LOCK TABLES `training_exams` WRITE;
/*!40000 ALTER TABLE `training_exams` DISABLE KEYS */;
/*!40000 ALTER TABLE `training_exams` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `training_feedback`
--

DROP TABLE IF EXISTS `training_feedback`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `training_feedback` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `enrollment_id` bigint unsigned NOT NULL,
  `session_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `rating` smallint unsigned DEFAULT NULL,
  `comments` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `questionnaire_json` json DEFAULT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'RECORDED',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `training_feedback_enrollment_id_index` (`enrollment_id`),
  KEY `training_feedback_session_id_index` (`session_id`),
  KEY `training_feedback_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `training_feedback`
--

LOCK TABLES `training_feedback` WRITE;
/*!40000 ALTER TABLE `training_feedback` DISABLE KEYS */;
/*!40000 ALTER TABLE `training_feedback` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `training_plans`
--

DROP TABLE IF EXISTS `training_plans`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `training_plans` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `year` smallint unsigned NOT NULL,
  `budget_cents` bigint unsigned NOT NULL DEFAULT '0',
  `currency` varchar(3) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CNY',
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `training_plans_code_unique` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `training_plans`
--

LOCK TABLES `training_plans` WRITE;
/*!40000 ALTER TABLE `training_plans` DISABLE KEYS */;
/*!40000 ALTER TABLE `training_plans` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `training_programs`
--

DROP TABLE IF EXISTS `training_programs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `training_programs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `default_capacity` smallint unsigned NOT NULL DEFAULT '0',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `training_programs_code_unique` (`code`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `training_programs`
--

LOCK TABLES `training_programs` WRITE;
/*!40000 ALTER TABLE `training_programs` DISABLE KEYS */;
INSERT INTO `training_programs` VALUES (1,'DEMO-SAFETY','职场安全培训','ACTIVE',20,'2026-12-30 22:55:17.000000','2026-12-30 22:55:17','2026-12-30 22:55:17');
/*!40000 ALTER TABLE `training_programs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `training_sessions`
--

DROP TABLE IF EXISTS `training_sessions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `training_sessions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `program_id` bigint unsigned NOT NULL,
  `starts_on` date NOT NULL,
  `ends_on` date NOT NULL,
  `starts_at` datetime(6) NOT NULL,
  `ends_at` datetime(6) NOT NULL,
  `capacity` smallint unsigned NOT NULL,
  `location` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SCHEDULED',
  `recorded_at` datetime(6) NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `plan_id` bigint unsigned DEFAULT NULL,
  `course_id` bigint unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `training_sessions_program_id_index` (`program_id`),
  KEY `training_sessions_plan_id_index` (`plan_id`),
  KEY `training_sessions_course_id_index` (`course_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `training_sessions`
--

LOCK TABLES `training_sessions` WRITE;
/*!40000 ALTER TABLE `training_sessions` DISABLE KEYS */;
/*!40000 ALTER TABLE `training_sessions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `travel_attendance_links`
--

DROP TABLE IF EXISTS `travel_attendance_links`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `travel_attendance_links` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `travel_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `from_date` date NOT NULL,
  `to_date` date NOT NULL,
  `source_case_id` bigint unsigned NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `retired_at` datetime(6) DEFAULT NULL,
  `retire_reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `travel_attendance_links_travel_id_unique` (`travel_id`),
  KEY `travel_attendance_range_idx` (`employment_id`,`from_date`,`to_date`),
  KEY `travel_attendance_links_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `travel_attendance_links`
--

LOCK TABLES `travel_attendance_links` WRITE;
/*!40000 ALTER TABLE `travel_attendance_links` DISABLE KEYS */;
/*!40000 ALTER TABLE `travel_attendance_links` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `travel_expenses`
--

DROP TABLE IF EXISTS `travel_expenses`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `travel_expenses` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `employment_id` bigint unsigned NOT NULL,
  `travel_id` bigint unsigned NOT NULL,
  `category` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount_cents` bigint unsigned NOT NULL,
  `receipt_file_id` bigint unsigned DEFAULT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CLAIMED',
  `note` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `travel_expenses_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `travel_expenses`
--

LOCK TABLES `travel_expenses` WRITE;
/*!40000 ALTER TABLE `travel_expenses` DISABLE KEYS */;
/*!40000 ALTER TABLE `travel_expenses` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `travel_policies`
--

DROP TABLE IF EXISTS `travel_policies`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `travel_policies` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `city_tier` varchar(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  `hotel_cap_cents` bigint unsigned NOT NULL,
  `transport_cap_cents` bigint unsigned NOT NULL DEFAULT '0',
  `effective_from` date NOT NULL,
  `version` int unsigned NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PUBLISHED',
  `created_by` bigint unsigned NOT NULL,
  `created_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `travel_policies_city_tier_effective_from_unique` (`city_tier`,`effective_from`),
  UNIQUE KEY `travel_policies_city_tier_version_unique` (`city_tier`,`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `travel_policies`
--

LOCK TABLES `travel_policies` WRITE;
/*!40000 ALTER TABLE `travel_policies` DISABLE KEYS */;
/*!40000 ALTER TABLE `travel_policies` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `travel_request_changes`
--

DROP TABLE IF EXISTS `travel_request_changes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `travel_request_changes` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `travel_id` bigint unsigned NOT NULL,
  `employment_id` bigint unsigned NOT NULL,
  `case_id` bigint unsigned DEFAULT NULL,
  `original_json` json NOT NULL,
  `proposed_json` json NOT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
  `recorded_at` datetime(6) NOT NULL,
  `applied_at` datetime(6) DEFAULT NULL,
  `created_at` timestamp(6) NULL DEFAULT NULL,
  `updated_at` timestamp(6) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `travel_request_changes_case_id_unique` (`case_id`),
  KEY `travel_change_status_idx` (`travel_id`,`status`),
  KEY `travel_request_changes_travel_id_index` (`travel_id`),
  KEY `travel_request_changes_employment_id_index` (`employment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `travel_request_changes`
--

LOCK TABLES `travel_request_changes` WRITE;
/*!40000 ALTER TABLE `travel_request_changes` DISABLE KEYS */;
/*!40000 ALTER TABLE `travel_request_changes` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `user_roles`
--

DROP TABLE IF EXISTS `user_roles`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_roles` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `role_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `valid_from` timestamp NOT NULL,
  `valid_to` timestamp NULL DEFAULT NULL,
  `granted_by` bigint unsigned DEFAULT NULL,
  `reason` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `auth_version` bigint unsigned NOT NULL DEFAULT '1',
  `created_at` timestamp NOT NULL,
  `binding_key` varchar(26) COLLATE utf8mb4_unicode_ci NOT NULL,
  `state` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `row_version` int unsigned NOT NULL DEFAULT '1',
  `revoked_at` timestamp NULL DEFAULT NULL,
  `revoked_by` bigint unsigned DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `valid_from_date` date DEFAULT NULL,
  `valid_to_date` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `user_roles_user_id_index` (`user_id`),
  KEY `user_roles_role_code_index` (`role_code`),
  KEY `user_roles_valid_from_index` (`valid_from`),
  KEY `user_roles_valid_to_index` (`valid_to`),
  KEY `user_roles_binding_version_idx` (`binding_key`,`auth_version`),
  KEY `user_roles_user_state_version_idx` (`user_id`,`state`,`auth_version`)
) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `user_roles`
--

LOCK TABLES `user_roles` WRITE;
/*!40000 ALTER TABLE `user_roles` DISABLE KEYS */;
INSERT INTO `user_roles` VALUES (1,1,'SUPER_ADMIN','2026-12-30 00:00:00','2027-01-29 00:00:00',NULL,'CLI iam:bind-role',1,'2026-12-30 22:54:50','01MB4JKM5CY8B36WQSEAGPFX3M','ACTIVE',1,NULL,NULL,'2026-12-30 22:54:50',NULL,NULL),(2,1,'SUPER_ADMIN','2026-12-30 00:00:00','2027-01-29 00:00:00',NULL,'CLI iam:bind-role',2,'2026-12-30 22:54:50','01MB4JKM5CY8B36WQSEAGPFX3M','ACTIVE',1,NULL,NULL,'2026-12-30 22:54:50',NULL,NULL),(3,1,'SYSTEM_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00',NULL,'Synthetic demo seed',2,'2026-12-30 22:55:11','01MB4JM8M5TQPKFQB11FTRBMJ0','ACTIVE',1,NULL,NULL,'2026-12-30 22:55:11',NULL,NULL),(4,2,'HR_ADMIN','2026-12-30 00:00:00','2027-12-30 00:00:00',NULL,'Synthetic demo seed',1,'2026-12-30 22:55:11','01MB4JM91NQQS57KNHM4HQTSQ9','ACTIVE',1,NULL,NULL,'2026-12-30 22:55:11',NULL,NULL),(5,3,'LINE_MANAGER','2026-12-30 00:00:00','2027-12-30 00:00:00',NULL,'Synthetic demo seed',1,'2026-12-30 22:55:13','01MB4JMAC5905A0ZNM6234ADF2','ACTIVE',1,NULL,NULL,'2026-12-30 22:55:13',NULL,NULL),(6,5,'PAYROLL_SPECIALIST','2026-12-30 00:00:00','2027-12-30 00:00:00',NULL,'Synthetic demo seed',1,'2026-12-30 22:55:13','01MB4JMAQJHYQWASNRJXWXNQ01','ACTIVE',1,NULL,NULL,'2026-12-30 22:55:13',NULL,NULL),(7,6,'PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00',NULL,'Synthetic demo seed',1,'2026-12-30 22:55:13','01MB4JMAX8T02G8Q9E60EP96QF','ACTIVE',1,NULL,NULL,'2026-12-30 22:55:13',NULL,NULL),(8,7,'PAYROLL_APPROVER','2026-12-30 00:00:00','2027-12-30 00:00:00',NULL,'Synthetic demo seed',1,'2026-12-30 22:55:13','01MB4JMB0E0E40M1K3N38ATFWE','ACTIVE',1,NULL,NULL,'2026-12-30 22:55:13',NULL,NULL);
/*!40000 ALTER TABLE `user_roles` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `users`
--

DROP TABLE IF EXISTS `users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `users` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `username` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `email` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `password_hash` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',
  `auth_version` bigint unsigned NOT NULL DEFAULT '1',
  `person_id` bigint unsigned DEFAULT NULL,
  `mfa_enrolled_at` timestamp NULL DEFAULT NULL,
  `is_privileged` tinyint(1) NOT NULL DEFAULT '0',
  `last_login_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `display_name` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `row_version` int unsigned NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `users_username_unique` (`username`),
  KEY `users_person_id_index` (`person_id`)
) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `users`
--

LOCK TABLES `users` WRITE;
/*!40000 ALTER TABLE `users` DISABLE KEYS */;
INSERT INTO `users` VALUES (1,'demo.admin','demo.admin@example.test','$argon2id$v=19$m=65536,t=4,p=1$MUZKTDA4eGVhcDM1RWVUWQ$eRyuRBE6VEAyZtxSVH7zRZ29I9LcxdCzw/z+6cuSNCs','ACTIVE',2,NULL,NULL,1,'2026-12-31 00:47:27','2026-12-30 22:54:50','2026-12-31 00:47:27','系统管理员',1),(2,'demo.hr','demo.hr@example.test','$argon2id$v=19$m=65536,t=4,p=1$MUZKTDA4eGVhcDM1RWVUWQ$eRyuRBE6VEAyZtxSVH7zRZ29I9LcxdCzw/z+6cuSNCs','ACTIVE',1,NULL,NULL,0,'2026-12-31 00:47:30','2026-12-30 22:55:11','2026-12-31 00:47:30','人事管理员',1),(3,'demo.manager','demo.manager@example.test','$argon2id$v=19$m=65536,t=4,p=1$MUZKTDA4eGVhcDM1RWVUWQ$eRyuRBE6VEAyZtxSVH7zRZ29I9LcxdCzw/z+6cuSNCs','ACTIVE',1,NULL,NULL,0,'2026-12-30 23:33:37','2026-12-30 22:55:13','2026-12-30 23:33:37','部门经理',1),(4,'demo.employee','demo.employee@example.test','$argon2id$v=19$m=65536,t=4,p=1$MUZKTDA4eGVhcDM1RWVUWQ$eRyuRBE6VEAyZtxSVH7zRZ29I9LcxdCzw/z+6cuSNCs','ACTIVE',1,NULL,NULL,0,'2026-12-30 23:33:39','2026-12-30 22:55:13','2026-12-30 23:33:39','普通员工',1),(5,'demo.payroll','demo.payroll@example.test','$argon2id$v=19$m=65536,t=4,p=1$MUZKTDA4eGVhcDM1RWVUWQ$eRyuRBE6VEAyZtxSVH7zRZ29I9LcxdCzw/z+6cuSNCs','ACTIVE',1,NULL,NULL,0,'2026-12-30 23:33:40','2026-12-30 22:55:13','2026-12-30 23:33:40','薪资专员',1),(6,'demo.payroll.approver','demo.payroll.approver@example.test','$argon2id$v=19$m=65536,t=4,p=1$MUZKTDA4eGVhcDM1RWVUWQ$eRyuRBE6VEAyZtxSVH7zRZ29I9LcxdCzw/z+6cuSNCs','ACTIVE',1,NULL,NULL,0,'2026-12-30 23:09:54','2026-12-30 22:55:13','2026-12-30 23:09:54','薪资审批人',1),(7,'demo.payroll.publisher','demo.payroll.publisher@example.test','$argon2id$v=19$m=65536,t=4,p=1$MUZKTDA4eGVhcDM1RWVUWQ$eRyuRBE6VEAyZtxSVH7zRZ29I9LcxdCzw/z+6cuSNCs','ACTIVE',1,NULL,NULL,0,'2026-12-30 23:09:56','2026-12-30 22:55:13','2026-12-30 23:09:56','薪资发布人',1),(8,'ai_test_r38_user','ai_test_r38_user@example.test','$argon2id$v=19$m=65536,t=4,p=1$RmJGdmQ2OFkwSnJPNXczQQ$3Zmbp8fSOFVwbRslj/vqtPwTLj2hxgWvE618e/gd+a8','DISABLED',1,NULL,NULL,0,NULL,'2026-12-30 23:13:14','2026-12-30 23:13:14','AI_TEST_R38_USER',1);
/*!40000 ALTER TABLE `users` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `workflow_delegations`
--

DROP TABLE IF EXISTS `workflow_delegations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `workflow_delegations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `proxy_user_id` bigint unsigned NOT NULL,
  `principal_user_id` bigint unsigned NOT NULL,
  `valid_from` date NOT NULL,
  `valid_to` date NOT NULL,
  `max_amount_minor` bigint unsigned DEFAULT NULL,
  `scope_json` json DEFAULT NULL,
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `revoked_at` timestamp NULL DEFAULT NULL,
  `created_by` bigint unsigned NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `workflow_delegations`
--

LOCK TABLES `workflow_delegations` WRITE;
/*!40000 ALTER TABLE `workflow_delegations` DISABLE KEYS */;
/*!40000 ALTER TABLE `workflow_delegations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `workflow_instances`
--

DROP TABLE IF EXISTS `workflow_instances`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `workflow_instances` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `case_id` bigint unsigned NOT NULL,
  `current_node_key` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `started_at` timestamp NOT NULL,
  `completed_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `workflow_instances_case_id_unique` (`case_id`)
) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `workflow_instances`
--

LOCK TABLES `workflow_instances` WRITE;
/*!40000 ALTER TABLE `workflow_instances` DISABLE KEYS */;
INSERT INTO `workflow_instances` VALUES (1,1,'hr_review','COMPLETED','2026-12-30 23:13:31','2026-12-30 23:14:28'),(2,2,'hr_review','COMPLETED','2026-12-30 23:17:04','2026-12-30 23:17:06'),(3,3,'hr_review','COMPLETED','2026-12-30 23:20:05','2026-12-30 23:20:45'),(4,4,'hr_review','COMPLETED','2026-12-30 23:21:02','2026-12-30 23:21:04'),(5,5,'hr_review','COMPLETED','2026-12-30 23:21:17','2026-12-30 23:21:54'),(6,6,'hr_review','COMPLETED','2026-12-30 23:22:08','2026-12-30 23:22:10'),(7,7,'hr_review','COMPLETED','2026-12-30 23:23:19','2026-12-30 23:23:21'),(8,8,'hr_review','RUNNING','2026-12-30 23:29:40',NULL);
/*!40000 ALTER TABLE `workflow_instances` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `workflow_tasks`
--

DROP TABLE IF EXISTS `workflow_tasks`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `workflow_tasks` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `case_id` bigint unsigned NOT NULL,
  `node_key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `assignee_user_id` bigint unsigned NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `due_at` timestamp NULL DEFAULT NULL,
  `acted_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `workflow_tasks_case_id_node_key_assignee_user_id_unique` (`case_id`,`node_key`,`assignee_user_id`)
) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `workflow_tasks`
--

LOCK TABLES `workflow_tasks` WRITE;
/*!40000 ALTER TABLE `workflow_tasks` DISABLE KEYS */;
INSERT INTO `workflow_tasks` VALUES (1,1,'hr_review',2,'APPROVED','2026-12-31 23:13:31','2026-12-30 23:14:28','2026-12-30 23:13:31'),(2,2,'hr_review',2,'APPROVED','2026-12-31 23:17:04','2026-12-30 23:17:06','2026-12-30 23:17:04'),(3,3,'hr_review',2,'APPROVED','2026-12-31 23:20:05','2026-12-30 23:20:45','2026-12-30 23:20:05'),(4,4,'hr_review',2,'APPROVED','2026-12-31 23:21:02','2026-12-30 23:21:04','2026-12-30 23:21:02'),(5,5,'hr_review',2,'APPROVED','2026-12-31 23:21:17','2026-12-30 23:21:54','2026-12-30 23:21:17'),(6,6,'hr_review',2,'APPROVED','2026-12-31 23:22:08','2026-12-30 23:22:10','2026-12-30 23:22:08'),(7,7,'hr_review',2,'APPROVED','2026-12-31 23:23:19','2026-12-30 23:23:21','2026-12-30 23:23:19'),(8,8,'hr_review',2,'PENDING','2026-12-31 23:29:40',NULL,'2026-12-30 23:29:40');
/*!40000 ALTER TABLE `workflow_tasks` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `workflow_template_nodes`
--

DROP TABLE IF EXISTS `workflow_template_nodes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `workflow_template_nodes` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `template_id` bigint unsigned NOT NULL,
  `key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sequence` int unsigned NOT NULL,
  `assignee_rule_json` json DEFAULT NULL,
  `condition_json` json DEFAULT NULL,
  `required_count` int unsigned NOT NULL DEFAULT '1',
  `sla_hours` int unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `workflow_template_nodes_template_id_key_unique` (`template_id`,`key`),
  KEY `workflow_template_nodes_template_id_sequence_index` (`template_id`,`sequence`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `workflow_template_nodes`
--

LOCK TABLES `workflow_template_nodes` WRITE;
/*!40000 ALTER TABLE `workflow_template_nodes` DISABLE KEYS */;
/*!40000 ALTER TABLE `workflow_template_nodes` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `workflow_templates`
--

DROP TABLE IF EXISTS `workflow_templates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `workflow_templates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `version` int unsigned NOT NULL,
  `status` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',
  `definition_json` json NOT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `workflow_templates_code_version_unique` (`code`,`version`)
) ENGINE=InnoDB AUTO_INCREMENT=23 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `workflow_templates`
--

LOCK TABLES `workflow_templates` WRITE;
/*!40000 ALTER TABLE `workflow_templates` DISABLE KEYS */;
INSERT INTO `workflow_templates` VALUES (1,'leave.request','请假申请',2,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"approval\", \"name\": \"主管审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"MANAGER_OF_SUBJECT\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"time.leave.apply\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"aggregate_id_field\": \"case_id\", \"outcome_effect_type\": \"time.leave.pending.release\", \"reverse_effect_type\": \"time.leave.reverse\"}]}','2026-12-30 22:54:50'),(2,'attendance.correction','考勤更正申请',2,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"approval\", \"name\": \"主管审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"MANAGER_OF_SUBJECT\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"time.attendance.correction.apply\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(3,'travel.request','出差申请',2,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"approval\", \"name\": \"主管审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"MANAGER_OF_SUBJECT\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"time.travel.apply\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"aggregate_id_field\": \"case_id\", \"outcome_effect_type\": \"time.travel.apply\"}]}','2026-12-30 22:54:50'),(4,'overtime.request','加班申请',2,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"approval\", \"name\": \"主管审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"MANAGER_OF_SUBJECT\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"time.overtime.apply\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"aggregate_id_field\": \"case_id\", \"outcome_effect_type\": \"time.overtime.apply\"}]}','2026-12-30 22:54:50'),(5,'transfer.request','调动申请',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"approval\", \"name\": \"人事审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"MANAGER_OF_SUBJECT\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"workflow.noop\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(6,'contract.renewal','合同续签申请',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"approval\", \"name\": \"人事审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"MANAGER_OF_SUBJECT\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"workflow.noop\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(7,'onboarding.request','入职申请',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"approval\", \"name\": \"人事审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"MANAGER_OF_SUBJECT\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"workflow.noop\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(8,'offboarding.request','离职申请',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"approval\", \"name\": \"人事审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"MANAGER_OF_SUBJECT\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"workflow.noop\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(9,'payroll.approval','薪资审批',2,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"approve\", \"name\": \"薪资审批人\", \"type\": \"APPROVAL\", \"sequence\": 2, \"assignee_rule\": {\"role\": \"APPROVER\", \"type\": \"CASE_MEMBER\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"workflow.payroll.publish\", \"execution\": \"LOCAL\", \"aggregate_type\": \"payroll_run\", \"aggregate_id_field\": \"subject_id\"}]}','2026-12-30 22:54:50'),(10,'generic.approval','通用审批',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"approval\", \"name\": \"审批人\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"MANAGER_OF_SUBJECT\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"workflow.noop\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(11,'lifecycle.onboarding','员工入职',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"人事审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 48, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"lifecycle.onboarding\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"outbox_event_type\": \"lifecycle.onboarding.applied.v1\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(12,'lifecycle.probation_confirm','试用期转正',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"人事审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 48, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"lifecycle.probation_confirm\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"outbox_event_type\": \"lifecycle.probation_confirm.applied.v1\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(13,'lifecycle.assignment_change','岗位调动',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"人事审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 48, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"lifecycle.assignment_change\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"outbox_event_type\": \"lifecycle.assignment_change.applied.v1\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(14,'lifecycle.terms_change','雇佣条款变更',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"人事审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 48, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"lifecycle.terms_change\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"outbox_event_type\": \"lifecycle.terms_change.applied.v1\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(15,'lifecycle.offboard','员工离职',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"人事审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 48, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"lifecycle.offboard\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"outbox_event_type\": \"lifecycle.offboard.applied.v1\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(16,'lifecycle.contract_renew','合同续签',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"人事审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 48, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"lifecycle.contract_renew\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"outbox_event_type\": \"lifecycle.contract_renew.applied.v1\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(17,'lifecycle.rehire','员工返聘',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"人事审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 48, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"lifecycle.rehire\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"outbox_event_type\": \"lifecycle.rehire.applied.v1\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(18,'employee.profile.change','员工资料变更',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"人事审批\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 48, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"people.employee.change.apply\", \"execution\": \"LOCAL\", \"aggregate_type\": \"employee_change_request\", \"outbox_event_type\": \"people.employee.change.applied.v1\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(19,'notice.approval','公告审批',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"公告审核\", \"type\": \"APPROVAL\", \"sequence\": 2, \"sla_hours\": 24, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": []}','2026-12-30 22:54:50'),(20,'talent.requisition','招聘需求审批',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"招聘审核\", \"type\": \"APPROVAL\", \"sequence\": 2, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"talent.requisition.approve\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(21,'talent.offer','录用审批',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"招聘审核\", \"type\": \"APPROVAL\", \"sequence\": 2, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"talent.offer.approve\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"aggregate_id_field\": \"case_id\"}]}','2026-12-30 22:54:50'),(22,'talent.performance_appeal','绩效申诉',1,'PUBLISHED','{\"nodes\": [{\"key\": \"start\", \"name\": \"开始\", \"type\": \"START\", \"sequence\": 1}, {\"key\": \"hr_review\", \"name\": \"申诉审核\", \"type\": \"APPROVAL\", \"sequence\": 2, \"assignee_rule\": {\"type\": \"ROLE\", \"role_code\": \"HR_ADMIN\"}, \"required_count\": 1}, {\"key\": \"end\", \"name\": \"结束\", \"type\": \"END\", \"sequence\": 3}], \"effects\": [{\"type\": \"talent.performance_appeal.close\", \"execution\": \"LOCAL\", \"aggregate_type\": \"case\", \"aggregate_id_field\": \"case_id\", \"outcome_effect_type\": \"talent.performance_appeal.close\"}]}','2026-12-30 22:54:50');
/*!40000 ALTER TABLE `workflow_templates` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Dumping routines for database 'factoryhr'
--
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2026-12-31  2:01:42
