#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { createProtocol, describe } from './protocol.js';

const identity = (value) => value;

const USAGE = `Usage: waybill <command> <protocol.json>

Commands:
  describe <protocol.json>  Print a JSON summary of the protocol
  check <protocol.json>     Validate a protocol file; prints {ok:true} or {ok:false,errors:[...]}
  --help                    Print this help
`;

function functionField(message, field, index, errors) {
  const value = message[field];
  if (value === undefined || value === 'identity') return identity;
  errors.push(`messages[${index}].${field} must be "identity" when present`);
  return identity;
}

function prepare(doc) {
  const errors = [];
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    return { errors: ['protocol must be a JSON object'], protocol: null };
  }

  if (!Number.isInteger(doc.version) || doc.version < 1) {
    errors.push('version must be a positive integer');
  }
  if (doc.capabilities !== undefined && !Array.isArray(doc.capabilities)) {
    errors.push('capabilities must be an array');
  }
  if (!Array.isArray(doc.messages)) {
    errors.push('messages must be an array');
  }

  const messages = [];
  if (Array.isArray(doc.messages)) {
    doc.messages.forEach((message, index) => {
      if (message === null || typeof message !== 'object' || Array.isArray(message)) {
        errors.push(`messages[${index}] must be an object`);
        return;
      }
      const rawMigrate = message.migrate;
      let migrate = null;
      if (rawMigrate === 'identity') {
        migrate = identity;
      } else if (rawMigrate !== undefined && rawMigrate !== null) {
        errors.push(`messages[${index}].migrate must be "identity" or null when present`);
      }
      messages.push({
        type: message.type,
        version: message.version,
        encode: functionField(message, 'encode', index, errors),
        decode: functionField(message, 'decode', index, errors),
        migrate,
      });
    });
  }

  if (errors.length > 0) return { errors, protocol: null };

  try {
    const protocol = createProtocol({
      messages,
      version: doc.version,
      capabilities: doc.capabilities === undefined ? [] : doc.capabilities,
    });
    return { errors: [], protocol };
  } catch (err) {
    return { errors: [err instanceof Error ? err.message : String(err)], protocol: null };
  }
}

function readDocument(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function main(argv) {
  const [command, file, ...extra] = argv;

  if (command === undefined || command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(USAGE);
    return command === undefined ? 1 : 0;
  }
  if (command !== 'describe' && command !== 'check') {
    process.stderr.write(`waybill: unknown command "${command}"\n${USAGE}`);
    return 1;
  }
  if (typeof file !== 'string' || file.length === 0 || extra.length > 0) {
    process.stderr.write(`waybill: ${command} expects exactly one protocol.json path\n${USAGE}`);
    return 1;
  }

  let doc;
  try {
    doc = readDocument(file);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (command === 'check') {
      process.stdout.write(`${JSON.stringify({ ok: false, errors: [`cannot read protocol: ${message}`] })}\n`);
      return 1;
    }
    process.stderr.write(`waybill: cannot read protocol: ${message}\n`);
    return 1;
  }

  const { errors, protocol } = prepare(doc);

  if (command === 'check') {
    process.stdout.write(`${JSON.stringify(errors.length > 0 ? { ok: false, errors } : { ok: true })}\n`);
    return errors.length > 0 ? 1 : 0;
  }

  if (errors.length > 0) {
    process.stderr.write(`waybill: invalid protocol:\n${errors.join('\n')}\n`);
    return 1;
  }
  process.stdout.write(`${JSON.stringify(describe(protocol))}\n`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
