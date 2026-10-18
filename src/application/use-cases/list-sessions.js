class ListSessions {
  constructor({ registry }) {
    this.registry = registry;
  }

  execute() {
    return this.registry.list();
  }
}

module.exports = { ListSessions };
