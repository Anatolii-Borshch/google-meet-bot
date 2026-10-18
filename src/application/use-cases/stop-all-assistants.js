class StopAllAssistants {
  constructor({ registry }) {
    this.registry = registry;
  }

  execute({ reason }) {
    return Promise.all(this.registry.active().map((s) => s.stop(reason)));
  }
}

module.exports = { StopAllAssistants };
