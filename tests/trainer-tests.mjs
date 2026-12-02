import assert from 'node:assert/strict';
import { EXERCISES } from '../students/rel-k2m7/trainer/exercises.mjs';
import { accentOnlyError, assessAnswer, normalizeAnswer, sameAnswer } from '../students/rel-k2m7/trainer/checker.mjs';

const allowedTypes = new Set(['choice', 'build', 'translate', 'correct', 'question', 'dialogue', 'contrast']);
const required = ['id', 'type', 'topic', 'target', 'instruction', 'answers', 'hint', 'explanation', 'difficulty'];

assert.ok(EXERCISES.length >= 40, `expected at least 40 exercises, got ${EXERCISES.length}`);
assert.equal(new Set(EXERCISES.map(({ id }) => id)).size, EXERCISES.length, 'exercise IDs must be unique');

for (const exercise of EXERCISES) {
  for (const field of required) assert.ok(exercise[field] !== undefined, `${exercise.id}: missing ${field}`);
  assert.ok(allowedTypes.has(exercise.type), `${exercise.id}: unsupported type`);
  assert.equal(exercise.topic, 'essere-esserci', `${exercise.id}: wrong topic`);
  assert.ok(exercise.type === 'contrast' ? exercise.prompts?.length === 2 : exercise.prompt, `${exercise.id}: missing prompt`);
  assert.ok(exercise.answers.length > 0, `${exercise.id}: no answers`);
  if (exercise.type === 'choice') assert.ok(exercise.options?.length >= 3, `${exercise.id}: choice needs options`);
  if (exercise.type === 'build') assert.ok(exercise.tokens?.length >= 3, `${exercise.id}: build needs tokens`);
}

const counts = Object.fromEntries([...allowedTypes].map((type) => [type, EXERCISES.filter((exercise) => exercise.type === type).length]));
for (const [type, count] of Object.entries(counts)) assert.ok(count > 0, `missing format: ${type}`);

assert.equal(normalizeAnswer('  C’È   un bar. '), "c'è un bar");
assert.ok(sameAnswer('CI SONO due farmacie.', 'Ci sono due farmacie'));
assert.ok(!sameAnswer("C'e un bar.", "C'è un bar."), 'e must not equal è');
assert.ok(accentOnlyError("C'e un bar.", ["C'è un bar."]), 'accent error must be detected');

const translation = EXERCISES.find(({ id }) => id === 'ee-translate-01');
assert.ok(assessAnswer(translation, 'Ci sono due farmacie nella mia via.').correct, 'alternative word order must pass');
assert.ok(!assessAnswer(translation, 'Le farmacie sono nella mia via.').correct, 'different communicative meaning must not pass');
assert.ok(assessAnswer(translation, 'Le farmacie sono nella mia via.').targetError, 'wrong target form must be classified');

const contrast = EXERCISES.find(({ id }) => id === 'ee-contrast-01');
assert.ok(assessAnswer(contrast, ["C'è latte in frigo?", "Dov'è il latte?"]).correct, 'contrast pair must pass');
assert.ok(assessAnswer(contrast, ['Il latte è in frigo.', "Dov'è il latte?"]).targetError, 'contrast target confusion must be detected');

assert.ok(EXERCISES.some(({ answers }) => JSON.stringify(answers).includes('ci sono i miei amici')), 'bank must include definite nouns with esserci');

console.log(`Trainer tests passed: ${EXERCISES.length} exercises, 7 formats.`);
console.log(counts);
