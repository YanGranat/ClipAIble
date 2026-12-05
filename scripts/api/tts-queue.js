// @ts-check

class TTSQueue {
  #pending = [];
  #active = false;

  /**
   * @template T
   * @param {() => Promise<T>} synthesize
   * @returns {Promise<T>}
   */
  add(synthesize) {
    return new Promise((resolve, reject) => {
      this.#pending.push({ synthesize, resolve, reject });
      void this.#drain();
    });
  }

  async #drain() {
    if (this.#active) return;
    this.#active = true;
    try {
      while (this.#pending.length) {
        const { synthesize, resolve, reject } = this.#pending.shift();
        try {
          resolve(await synthesize());
        } catch (error) {
          reject(error);
        }
      }
    } finally {
      this.#active = false;
    }
  }

  getStatus() {
    return {
      queueLength: this.#pending.length,
      processing: this.#active,
      activeRequests: Number(this.#active)
    };
  }
}

export const ttsQueue = new TTSQueue();
