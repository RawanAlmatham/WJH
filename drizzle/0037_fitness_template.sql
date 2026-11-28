CREATE TABLE `fitnessCheckins` (
	`id` int AUTO_INCREMENT NOT NULL,
	`boardId` int NOT NULL,
	`userId` int NOT NULL,
	`date` varchar(10) NOT NULL,
	`area` varchar(60) NOT NULL DEFAULT '',
	`level` int NOT NULL,
	`note` varchar(500) NOT NULL DEFAULT '',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `fitnessCheckins_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `fitnessDayMarks` (
	`id` int AUTO_INCREMENT NOT NULL,
	`boardId` int NOT NULL,
	`userId` int NOT NULL,
	`date` varchar(10) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `fitnessDayMarks_id` PRIMARY KEY(`id`),
	CONSTRAINT `fitnessDayMarks_owner_date_idx` UNIQUE(`boardId`,`userId`,`date`)
);
--> statement-breakpoint
CREATE TABLE `fitnessExercises` (
	`id` int AUTO_INCREMENT NOT NULL,
	`boardId` int NOT NULL,
	`userId` int NOT NULL,
	`name` varchar(80) NOT NULL,
	`category` varchar(60) NOT NULL DEFAULT '',
	`url` varchar(500),
	`archived` boolean NOT NULL DEFAULT false,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `fitnessExercises_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `fitnessLogs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`boardId` int NOT NULL,
	`userId` int NOT NULL,
	`date` varchar(10) NOT NULL,
	`title` varchar(80) NOT NULL,
	`minutes` int NOT NULL DEFAULT 0,
	`note` varchar(500) NOT NULL DEFAULT '',
	`routineId` int,
	`sets` json NOT NULL,
	`version` int NOT NULL DEFAULT 1,
	`deletedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `fitnessLogs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `fitnessPlanDays` (
	`id` int AUTO_INCREMENT NOT NULL,
	`boardId` int NOT NULL,
	`userId` int NOT NULL,
	`weekday` int NOT NULL,
	`title` varchar(80) NOT NULL,
	`minutes` int NOT NULL DEFAULT 0,
	`routineId` int,
	`version` int NOT NULL DEFAULT 1,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `fitnessPlanDays_id` PRIMARY KEY(`id`),
	CONSTRAINT `fitnessPlanDays_owner_day_idx` UNIQUE(`boardId`,`userId`,`weekday`)
);
--> statement-breakpoint
CREATE TABLE `fitnessRoutines` (
	`id` int AUTO_INCREMENT NOT NULL,
	`boardId` int NOT NULL,
	`userId` int NOT NULL,
	`name` varchar(80) NOT NULL,
	`exerciseIds` json NOT NULL,
	`archived` boolean NOT NULL DEFAULT false,
	`version` int NOT NULL DEFAULT 1,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `fitnessRoutines_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `fitnessCheckins` ADD CONSTRAINT `fitnessCheckins_boardId_managementBoards_id_fk` FOREIGN KEY (`boardId`) REFERENCES `managementBoards`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fitnessCheckins` ADD CONSTRAINT `fitnessCheckins_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fitnessDayMarks` ADD CONSTRAINT `fitnessDayMarks_boardId_managementBoards_id_fk` FOREIGN KEY (`boardId`) REFERENCES `managementBoards`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fitnessDayMarks` ADD CONSTRAINT `fitnessDayMarks_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fitnessExercises` ADD CONSTRAINT `fitnessExercises_boardId_managementBoards_id_fk` FOREIGN KEY (`boardId`) REFERENCES `managementBoards`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fitnessExercises` ADD CONSTRAINT `fitnessExercises_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fitnessLogs` ADD CONSTRAINT `fitnessLogs_boardId_managementBoards_id_fk` FOREIGN KEY (`boardId`) REFERENCES `managementBoards`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fitnessLogs` ADD CONSTRAINT `fitnessLogs_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fitnessPlanDays` ADD CONSTRAINT `fitnessPlanDays_boardId_managementBoards_id_fk` FOREIGN KEY (`boardId`) REFERENCES `managementBoards`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fitnessPlanDays` ADD CONSTRAINT `fitnessPlanDays_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fitnessRoutines` ADD CONSTRAINT `fitnessRoutines_boardId_managementBoards_id_fk` FOREIGN KEY (`boardId`) REFERENCES `managementBoards`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fitnessRoutines` ADD CONSTRAINT `fitnessRoutines_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `fitnessCheckins_owner_idx` ON `fitnessCheckins` (`boardId`,`userId`,`date`);--> statement-breakpoint
CREATE INDEX `fitnessExercises_owner_idx` ON `fitnessExercises` (`boardId`,`userId`);--> statement-breakpoint
CREATE INDEX `fitnessLogs_owner_date_idx` ON `fitnessLogs` (`boardId`,`userId`,`date`);--> statement-breakpoint
CREATE INDEX `fitnessRoutines_owner_idx` ON `fitnessRoutines` (`boardId`,`userId`);