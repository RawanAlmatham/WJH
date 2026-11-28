CREATE TABLE `mealPlanEntries` (
	`id` int AUTO_INCREMENT NOT NULL,
	`boardId` int NOT NULL,
	`date` varchar(10) NOT NULL,
	`slot` varchar(20) NOT NULL,
	`title` varchar(120) NOT NULL DEFAULT '',
	`note` varchar(300) NOT NULL DEFAULT '',
	`titleEn` varchar(160) NOT NULL DEFAULT '',
	`noteEn` varchar(400) NOT NULL DEFAULT '',
	`translatedFrom` varchar(430),
	`recipeUrl` varchar(500),
	`version` int NOT NULL DEFAULT 1,
	`updatedBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `mealPlanEntries_id` PRIMARY KEY(`id`),
	CONSTRAINT `mealPlanEntries_cell_idx` UNIQUE(`boardId`,`date`,`slot`)
);
--> statement-breakpoint
CREATE TABLE `mealShoppingItems` (
	`id` int AUTO_INCREMENT NOT NULL,
	`boardId` int NOT NULL,
	`weekStart` varchar(10) NOT NULL,
	`name` varchar(120) NOT NULL,
	`nameEn` varchar(160) NOT NULL DEFAULT '',
	`quantity` varchar(60) NOT NULL DEFAULT '',
	`quantityEn` varchar(60) NOT NULL DEFAULT '',
	`checked` boolean NOT NULL DEFAULT false,
	`generated` boolean NOT NULL DEFAULT false,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `mealShoppingItems_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `mealPlanEntries` ADD CONSTRAINT `mealPlanEntries_boardId_managementBoards_id_fk` FOREIGN KEY (`boardId`) REFERENCES `managementBoards`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mealPlanEntries` ADD CONSTRAINT `mealPlanEntries_updatedBy_users_id_fk` FOREIGN KEY (`updatedBy`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mealShoppingItems` ADD CONSTRAINT `mealShoppingItems_boardId_managementBoards_id_fk` FOREIGN KEY (`boardId`) REFERENCES `managementBoards`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `mealShoppingItems_week_idx` ON `mealShoppingItems` (`boardId`,`weekStart`);