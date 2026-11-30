-- Run after all Drizzle tables. Only these eighteen relations belong to Zero replication.

CREATE PUBLICATION factory_zero_publication WITH (publish = 'insert, update, delete, truncate');

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.candidate_review;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.change;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.conversation_entry;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.delivery_approval;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.development_workspace;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.epic;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.knowledge_page;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.knowledge_page_outline;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.project;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.project_membership;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.read_version;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.requirement_approval;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.requirement_revision;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.runtime_attempt;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.ticket;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.ticket_conversation;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.ticket_dependency;

ALTER PUBLICATION factory_zero_publication ADD TABLE ONLY factory.verification;
