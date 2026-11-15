// Atlassian's hosted model, stood in for: `fake.answer(prompt)` says what it returns. Outside a test nothing is
// set, and the call fails as it would with no model, so a hard recall goes to a person.
export const fake = { answer: null, calls: 0 };
export async function chat(prompt) {
  if (!fake.answer) throw new Error("No hosted model outside Forge.");
  fake.calls++;
  return fake.answer(prompt);
}
