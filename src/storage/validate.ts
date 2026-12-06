import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import schema from './schema.json';

// Tudo que é gravado ou que entra (restauração, importação, sincronização) passa pelo schema v1.1.
const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addSchema(schema);
const ID = (schema as { $id: string }).$id;

export type Def = 'Transaction' | 'Account' | 'Category' | 'Invoice' | 'Budget' | 'Plan' | 'Position' | 'Movement' | 'Calendar' | 'Household';

export class InvalidDataError extends Error {}

const cache = new Map<string, ReturnType<typeof ajv.compile>>();
function validator(def: Def | 'file') {
  let v = cache.get(def);
  if (!v) {
    v = def === 'file' ? ajv.getSchema(ID)! : ajv.getSchema(`${ID}#/$defs/${def}`)!;
    cache.set(def, v);
  }
  return v;
}

function explain(errors: typeof ajv.errors) {
  return (errors ?? []).slice(0, 4).map(e => `${e.instancePath || '/'} ${e.message}`).join('; ');
}

/** Valida um registro de um tipo do schema. */
export function assertRecord(def: Def, rec: unknown, label: string = def): void {
  const v = validator(def);
  if (!v(rec)) throw new InvalidDataError(`${label} fora do padrão: ${explain(v.errors)}`);
}

/** Valida um arquivo inteiro (envelope com `kind`). */
export function assertFile(file: unknown): void {
  const v = validator('file');
  if (!v(file)) throw new InvalidDataError(`Arquivo fora do padrão v1: ${explain(v.errors)}`);
}
