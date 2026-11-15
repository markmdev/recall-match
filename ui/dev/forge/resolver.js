export default class Resolver {
  made = {};
  define(name, make) { this.made[name] = make; return this; }
  getDefinitions() { return this.made; }
}
