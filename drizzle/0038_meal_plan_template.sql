CREATE TABLE `mealPlanEntries` (
	`id` int AUTO_INCREMENT NOT NULL,
	`boardId` int NOT NULL,
	`date` varchar(10) NOT NULL,
	`slot` varchar(20) NOT NULL,
	`title` varchar(120) NOT NULL DEFAULT '',
	`note` varchar(300) NOT NULL DEFAULT '',
	`version` int NOT NULL DEFAULT 1,
	`updatedBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `mealPlanEntries_id` PRIMARY KEY(`id`),
	CONSTRAINT `mealPlanEntries_cell_idx` UNIQUE(`boardId`,`date`,`slot`)
);
--> statement-breakpoint
ALTER TABLE `mealPlanEntries` ADD CONSTRAINT `mealPlanEntries_boardId_managementBoards_id_fk` FOREIGN KEY (`boardId`) REFERENCES `managementBoards`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mealPlanEntries` ADD CONSTRAINT `mealPlanEntries_updatedBy_users_id_fk` FOREIGN KEY (`updatedBy`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;