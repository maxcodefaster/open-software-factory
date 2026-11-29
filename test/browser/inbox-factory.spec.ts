import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createInterface } from "node:readline";
import { expect } from "@playwright/test";
import { z } from "zod";
import { createDatabase } from "#db/client";
import { test } from "../fixtures/browser-test";
import { ownedBrowserEnvironment } from "../fixtures/owned-browser-run";
import { openProjectMenu } from "../fixtures/project-menu";
import { fixtureValue } from "../fixtures/value";

test("the Home Needs you strip surfaces questions and archives receipts without commissioning work", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const environment = await ownedBrowserEnvironment();
  const host = spawn(
    "mise",
    ["exec", "--", "bun", "--no-env-file", "test/fixtures/inbox-browser-host.ts"],
    {
      env: environment,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const ready = z.object({ fixtureBase: z.url(), id: z.uuid(), databaseURL: z.string() });
  let stderr = "";
  host.stderr.on("data", (chunk) => {
    stderr += String(chunk);
  });
  let database: ReturnType<typeof createDatabase> | undefined;
  const stopped = new Promise<void>((resolve) => host.once("exit", () => resolve()));
  try {
    const fixture = await new Promise<z.infer<typeof ready>>((resolve, reject) => {
      createInterface({ input: host.stdout }).on("line", (line) => {
        if (line.startsWith("Owned ")) console.info(line);
        if (line.startsWith('{"fixtureBase"')) {
          try {
            resolve(ready.parse(JSON.parse(line)));
          } catch (cause) {
            reject(cause);
          }
        }
      });
      host.once("exit", () => reject(new Error(`Owned Inbox host exited: ${stderr.slice(-2000)}`)));
    });
    const previous = process.env["DATABASE_URL"];
    process.env["DATABASE_URL"] = fixture.databaseURL;
    database = createDatabase(2);
    if (previous === undefined) delete process.env["DATABASE_URL"];
    else process.env["DATABASE_URL"] = previous;
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(fixture.fixtureBase);
    await page.getByLabel("Email", { exact: true }).fill(`owned-${fixture.id}@factory.local`);
    await page.getByLabel("Password", { exact: true }).fill("owned-process-password-not-a-secret");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("button", { name: /^Settings/ })).toBeVisible();
    const [administrator] = await database.client<
      { id: string }[]
    >`SELECT user_id AS id FROM factory.administrator`;
    if (!administrator) throw new Error("Owned Inbox administrator is missing");
    const projects = [crypto.randomUUID(), crypto.randomUUID()];
    const tickets = [crypto.randomUUID(), crypto.randomUUID()];
    const questions = [crypto.randomUUID(), crypto.randomUUID()];
    for (let index = 0; index < 2; index++) {
      const projectID = fixtureValue(projects[index], "projects[index]"),
        ticketID = fixtureValue(tickets[index], "tickets[index]"),
        questionID = fixtureValue(questions[index], "questions[index]");
      const conversationID = crypto.randomUUID();
      await database.client`INSERT INTO factory.project(id,slug,name,repository_url,default_branch,actor_template_path,created_by)
        VALUES(${projectID},${`inbox-${projectID}`},${`Inbox proof ${index + 1}`},
          'https://example.invalid/owned-inbox.git','main','.factory/actor-template.json',${administrator.id})`;
      await database.client`INSERT INTO factory.project_membership(project_id,user_id,role,updated_by)
        VALUES(${projectID},${administrator.id},'developer',${administrator.id})`;
      await database.client`INSERT INTO factory.ticket(id,project_id,title,state,created_by)
        VALUES(${ticketID},${projectID},${`Clarify invoice flow ${index + 1}`},'ready',${administrator.id})`;
      await database.client`INSERT INTO factory.ticket_conversation(id,project_id,ticket_id,mode,created_by)
        VALUES(${conversationID},${projectID},${ticketID},'plan',${administrator.id})`;
      await database.client`INSERT INTO factory.conversation_entry(id,conversation_id,ordinal,kind,actor,mode,body,payload)
        VALUES(${questionID},${conversationID},1,'question','project-agent','plan',
          ${`Which customer flow for Project ${index + 1}?`},
          ${JSON.stringify({ question: { type: "free-text", prompt: `Which customer flow for Project ${index + 1}?`, placeholder: "Describe the customer flow" } })}::jsonb)`;
    }

    // Switch to Project 1 and verify Project 1's Needs you pill opens the exact shared question
    await openProjectMenu(page);
    await page
      .getByRole("button")
      .filter({ hasText: `inbox-${projects[0]}` })
      .click();
    await expect(page.getByRole("button", { name: /open project menu$/i })).toHaveText(
      "Inbox proof 1",
    );

    const needsYou = page.getByRole("region", { name: "Needs you" });
    await expect(needsYou.getByRole("button", { name: /Clarify invoice flow 1/ })).toBeVisible();
    await needsYou.getByRole("button", { name: /Clarify invoice flow 1/ }).click();
    const question = page.locator(`#conversation-entry-${questions[0]}`);
    await expect(question).toBeFocused();
    await expect(question).toContainText("Which customer flow for Project 1?");
    const inlineCard = page.getByRole("complementary", { name: "Ticket summary" });
    await expect(inlineCard).toBeVisible();
    expect(await database.client`SELECT id FROM factory.agent_turn`).toHaveLength(0);

    // Clicking Open Ticket on the inline card opens the Ticket document side-by-side
    await inlineCard.getByRole("button", { name: /Open Ticket/ }).click();
    await expect(page.getByRole("article", { name: "Ticket document", exact: true })).toBeVisible();

    await mkdir(".factory/test-results/inbox", { recursive: true });
    await page.screenshot({
      path: ".factory/test-results/inbox/real-factory-question-1440.png",
      fullPage: true,
    });

    // On narrow viewport, Home pill in Top Dock carries the Needs you badge count
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator(".top-dock-badge")).toBeVisible();

    // Right-clicking a Needs you pill on Home archives its inbox receipt
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.getByRole("button", { name: /^Home/ }).click();
    const pillButton = needsYou.getByRole("button", { name: /Clarify invoice flow 1/ });
    await expect(pillButton).toBeVisible();
    await pillButton.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Archive", exact: true }).click();
    const [conversation] = await database.client<{ id: string }[]>`
      SELECT id FROM factory.ticket_conversation WHERE ticket_id=${fixtureValue(tickets[0], "tickets[0]")}`;
    if (!conversation) throw new Error("Owned discussion is missing");
    const receipt = async () =>
      (
        await fixtureValue(database, "database").client<{ archived: boolean }[]>`
      SELECT coalesce((payload->>'archived')::boolean, false) AS archived
      FROM factory.operation
      WHERE kind='inbox.receipt'
        AND idempotency_key=${`inbox.receipt:${administrator.id}:conversation:${conversation.id}:original`}`
      )[0];
    await expect.poll(receipt).toEqual({ archived: true });
    expect(await database.client`SELECT id FROM factory.agent_turn`).toHaveLength(0);
    expect(errors).toEqual([]);
  } finally {
    await database?.client.end();
    host.kill("SIGTERM");
    await stopped;
  }
});
