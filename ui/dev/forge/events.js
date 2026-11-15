// A queue whose consumer is called straight away, a little later, as Forge's would be.
export class Queue {
  async push({ body }) {
    setTimeout(async () => (await import("../../../src/index.js")).jobs({ body }), 300);
  }
}
