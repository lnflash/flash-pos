#!/usr/bin/env node
// Would the Flash backend accept every GraphQL operation this app sends?
//
// The app's operations are hand-written `gql` strings with no generated
// types, so a typo or a field the backend never had only shows up on a
// device. This script collects every gql`...` literal under src/ and in
// App.tsx and validates it against the backend's public schema.
//
// The schema is read from lnflash/flash at the release named in
// src/graphql/backend-schema.version. The backend generates that file from
// its resolvers and its CI refuses a commit where the two disagree, so it is
// what that release serves. Pinning a release keeps this check repeatable:
// it changes only when someone bumps the version file.
//
// Usage: node scripts/check-graphql-operations.js [release]
// Exit codes: 0 valid, 1 an operation is invalid, 2 the backend schema could
// not be read. A read failure and an invalid operation must not look alike.

/* global AbortSignal */
const fs = require('fs');
const path = require('path');
const {
  buildSchema,
  parse,
  validate,
  specifiedRules,
  NoUnusedFragmentsRule,
} = require('graphql');

const ROOT = path.join(__dirname, '..');
const VERSION_FILE = path.join(ROOT, 'src/graphql/backend-schema.version');
const SCHEMA_URL = version =>
  `https://raw.githubusercontent.com/lnflash/flash/${version}/src/graphql/public/schema.graphql`;
// Release tags are bare semver. The version goes into a URL, so nothing else
// is accepted.
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const GQL_LITERAL = /\bgql\s*`([^`]*)`/g;

class ReadError extends Error {}

const sourceFiles = dir =>
  fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')
      ? [full]
      : [];
  });

const collectOperations = () => {
  const files = [
    ...sourceFiles(path.join(ROOT, 'src')),
    path.join(ROOT, 'App.tsx'),
  ];
  const operations = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(GQL_LITERAL)) {
      const line = text.slice(0, match.index).split('\n').length;
      operations.push({
        file: path.relative(ROOT, file),
        line,
        body: match[1],
      });
    }
  }
  return operations;
};

const fetchSchema = async version => {
  const url = SCHEMA_URL(version);
  let response;
  try {
    response = await fetch(url, {signal: AbortSignal.timeout(30000)});
  } catch (err) {
    throw new ReadError(`could not reach ${url}: ${err.message}`);
  }
  if (!response.ok) {
    throw new ReadError(`${url} answered HTTP ${response.status}`);
  }
  return response.text();
};

const main = async () => {
  const version = (
    process.argv[2] || fs.readFileSync(VERSION_FILE, 'utf8')
  ).trim();
  if (!VERSION_PATTERN.test(version)) {
    console.error(`"${version}" is not a backend release like 0.9.116`);
    return 1;
  }

  const operations = collectOperations();
  if (operations.length === 0) {
    console.error(
      'Found no gql`...` operations. If they moved, update this script.',
    );
    return 1;
  }

  const schema = buildSchema(await fetchSchema(version));
  const rules = specifiedRules.filter(rule => rule !== NoUnusedFragmentsRule);
  const problems = [];

  for (const operation of operations) {
    const where = `${operation.file}:${operation.line}`;
    if (operation.body.includes('${')) {
      // An interpolated document cannot be checked as text.
      problems.push(
        `${where}: uses \${...} inside gql, which this check cannot read. ` +
          'Write the document out in full.',
      );
    } else {
      let errors;
      try {
        errors = validate(schema, parse(operation.body), rules);
      } catch (err) {
        errors = [err];
      }
      for (const error of errors) {
        problems.push(`${where}: ${error.message}`);
      }
    }
  }

  if (problems.length === 0) {
    console.log(
      `All ${operations.length} operations are valid against backend release ${version}.`,
    );
    return 0;
  }

  console.error(
    `${problems.length} problem(s) against backend release ${version}:\n`,
  );
  for (const problem of problems) {
    console.error(`  - ${problem}`);
  }
  console.error(
    '\nIf the operation needs a newer backend, bump ' +
      'src/graphql/backend-schema.version to a release that has it.',
  );
  return 1;
};

main().then(
  code => process.exit(code),
  err => {
    if (err instanceof ReadError) {
      console.error(
        `Could not read the backend schema (not an operation problem): ${err.message}`,
      );
      process.exit(2);
    }
    console.error(err);
    process.exit(1);
  },
);
