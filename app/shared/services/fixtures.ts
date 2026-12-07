import { session, db } from "@elements/app";

export interface Fixture {
  userId: string;
  email: string;
  adminId: string;
  serviceId: string;
  slug: string;
  commits: string[];
  stagingId: string;
  productionId: string;
}

/**
 * One service with two environments, three commits and two accounts, for
 * tests. Each test builds what it reads. The slug carries a prefix so it never
 * collides with a seeded service, and the slug and emails carry a random
 * suffix so parallel test files never insert the same unique value.
 */
export function makeFixture(name = "checkout"): Fixture {
  let suffix = crypto.randomUUID().slice(0, 8);
  let slug = `test-${name}-${suffix}`;
  let email = `eng-${name}-${suffix}@test.dev`;

  let userId = db.query<{ id: string }>`
    insert into users (email, name, role, passwordHash)
         values (${email}, 'Test Engineer', 'engineer', crypt('password1', genSalt('bf', 4)))
      returning id
  `.firstOrThrow().id;

  let adminId = db.query<{ id: string }>`
    insert into users (email, name, role, passwordHash)
         values (${`admin-${name}-${suffix}@test.dev`}, 'Test Admin', 'admin', crypt('password1', genSalt('bf', 4)))
      returning id
  `.firstOrThrow().id;

  let serviceId = db.query<{ id: string }>`
    insert into services (slug, name, team, language)
         values (${slug}, ${name}, 'Commerce', 'TypeScript')
      returning id
  `.firstOrThrow().id;

  let commits = [1, 2, 3].map((n) => db.query<{ id: string }>`
    insert into commits (serviceId, sha, message, author, version, committedAt)
         values (${serviceId}, ${`${slug}${n}`.padEnd(40, "0")}, ${`change ${n}`}, 'Test', ${`1.0.${n}`}, now() - ${`${4 - n} hours`}::interval)
      returning id
  `.firstOrThrow().id);

  let env = (name: string) => db.query<{ id: string }>`
    insert into environments (serviceId, name, health) values (${serviceId}, ${name}, 'healthy') returning id
  `.firstOrThrow().id;

  return { userId, email, adminId, serviceId, slug, commits, stagingId: env("staging"), productionId: env("production") };
}

/**
 * A finished deploy, as history. A succeeded one that got past release
 * becomes what its environment runs.
 */
export function finishedDeploy(
  f: Fixture,
  commitId: string,
  environment: "staging" | "production",
  status: "succeeded" | "failed",
  minutesAgo: number,
  failedStage: string | null = null,
): string {
  let id = db.query<{ id: string }>`
    insert into deploys (serviceId, environment, commitId, status, failedStage, userId, createdAt, startedAt, finishedAt)
         values (${f.serviceId}, ${environment}, ${commitId}, ${status}, ${failedStage}, ${f.userId},
                 now() - ${`${minutesAgo} minutes`}::interval,
                 now() - ${`${minutesAgo} minutes`}::interval,
                 now() - ${`${minutesAgo - 5} minutes`}::interval)
      returning id
  `.firstOrThrow().id;

  db.query`
    insert into deployStages (deployId, name, position, status, startedAt, finishedAt)
         values (${id}, 'build', 1, 'succeeded', now() - ${`${minutesAgo} minutes`}::interval, now() - ${`${minutesAgo - 2} minutes`}::interval)
  `;

  if (status === "succeeded" || failedStage === "health check") {
    db.query`update environments set currentDeployId = ${id} where serviceId = ${f.serviceId} and name = ${environment}`;
  }

  return id;
}

export function loginAs(userId: string) {
  session.login({ userId, userName: "Test" });
}
