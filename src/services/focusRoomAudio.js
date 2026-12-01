const ambientProfiles = {
  rain: { filter: 'lowpass', frequency: 2200, volume: 0.19, color: 'pink' },
  forest: { filter: 'lowpass', frequency: 4200, volume: 0.07, color: 'pink', chirps: true },
  ocean: { filter: 'lowpass', frequency: 650, volume: 0.22, color: 'brown', swell: true },
  'white-noise': { filter: 'lowpass', frequency: 12000, volume: 0.12, color: 'white' },
  'brown-noise': { filter: 'lowpass', frequency: 360, volume: 0.2, color: 'brown' },
  fireplace: { filter: 'bandpass', frequency: 750, volume: 0.12, color: 'pink', crackles: true },
  wind: { filter: 'lowpass', frequency: 900, volume: 0.12, color: 'brown', swell: true },
  library: { filter: 'lowpass', frequency: 1800, volume: 0.055, color: 'pink' },
}

export class FocusRoomAudio {
  constructor() {
    this.context = null
    this.master = null
    this.layers = new Map()
    this.noiseBuffers = new Map()
    this.muted = false
    this.volume = 30
  }

  async prepare() {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext
    if (!AudioContextConstructor) throw new Error('Web Audio is not supported in this browser.')
    if (!this.context) {
      this.context = new AudioContextConstructor()
      this.master = this.context.createGain()
      this.master.gain.value = this.muted ? 0 : 1
      this.master.connect(this.context.destination)
    }
    if (this.context.state === 'suspended') await this.context.resume()
    return this.context
  }

  createNoiseBuffer(color) {
    if (this.noiseBuffers.has(color)) return this.noiseBuffers.get(color)
    const context = this.context
    const buffer = context.createBuffer(1, context.sampleRate * 3, context.sampleRate)
    const channel = buffer.getChannelData(0)
    let brown = 0
    for (let index = 0; index < channel.length; index += 1) {
      const white = Math.random() * 2 - 1
      if (color === 'brown') {
        brown = (brown + 0.018 * white) / 1.018
        channel[index] = brown * 3.5
      } else if (color === 'pink') {
        channel[index] = (white * 0.55 + Math.sin(index / 300) * 0.08) * 0.78
      } else {
        channel[index] = white * 0.62
      }
    }
    this.noiseBuffers.set(color, buffer)
    return buffer
  }

  async startAmbient(id, volume = this.volume) {
    if (id === 'soft-instrumental') {
      await this.startInstrumental(volume)
      return
    }
    const profile = ambientProfiles[id]
    if (!profile) throw new Error('That ambient sound is not supported.')
    const context = await this.prepare()
    this.stopAmbient(id)

    const source = context.createBufferSource()
    source.buffer = this.createNoiseBuffer(profile.color)
    source.loop = true
    const filter = context.createBiquadFilter()
    filter.type = profile.filter
    filter.frequency.value = profile.frequency
    const gain = context.createGain()
    gain.gain.value = profile.volume * (Math.max(0, Math.min(100, volume)) / 100)
    source.connect(filter)
    filter.connect(gain)
    gain.connect(this.master)
    source.start()

    const layer = { source, filter, gain, oscillators: [], timers: [] }
    this.layers.set(id, layer)
    if (profile.swell) {
      const lfo = context.createOscillator()
      const lfoGain = context.createGain()
      lfo.frequency.value = id === 'ocean' ? 0.12 : 0.08
      lfoGain.gain.value = profile.volume * 0.22
      lfo.connect(lfoGain)
      lfoGain.connect(gain.gain)
      lfo.start()
      layer.oscillators.push(lfo)
    }
    if (profile.chirps) this.scheduleChirp(layer)
    if (profile.crackles) this.scheduleCrackle(layer, profile.volume)
  }

  async startInstrumental(volume = this.volume) {
    const context = await this.prepare()
    this.stopAmbient('soft-instrumental')
    const gain = context.createGain()
    gain.gain.value = 0.018 * (Math.max(0, Math.min(100, volume)) / 100)
    gain.connect(this.master)
    const oscillators = [220, 261.63, 329.63].map((frequency, index) => {
      const oscillator = context.createOscillator()
      const voiceGain = context.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.value = frequency
      voiceGain.gain.value = index === 0 ? 0.45 : 0.28
      oscillator.connect(voiceGain)
      voiceGain.connect(gain)
      oscillator.start()
      return oscillator
    })
    this.layers.set('soft-instrumental', { gain, oscillators, timers: [] })
  }

  scheduleChirp(layer) {
    const chirp = () => {
      if (!this.layers.has('forest')) return
      const context = this.context
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      const now = context.currentTime
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(1900 + Math.random() * 900, now)
      oscillator.frequency.exponentialRampToValueAtTime(2600 + Math.random() * 1100, now + 0.08)
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.exponentialRampToValueAtTime(0.012, now + 0.04)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2)
      oscillator.connect(gain)
      gain.connect(this.master)
      oscillator.start(now)
      oscillator.stop(now + 0.22)
      const timer = window.setTimeout(chirp, 1800 + Math.random() * 4000)
      layer.timers.push(timer)
    }
    const timer = window.setTimeout(chirp, 1200 + Math.random() * 1600)
    layer.timers.push(timer)
  }

  scheduleCrackle(layer, profileVolume) {
    const crackle = () => {
      if (!this.layers.has('fireplace')) return
      const context = this.context
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      const now = context.currentTime
      oscillator.type = 'triangle'
      oscillator.frequency.value = 180 + Math.random() * 500
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, profileVolume * 0.045), now + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08)
      oscillator.connect(gain)
      gain.connect(this.master)
      oscillator.start(now)
      oscillator.stop(now + 0.1)
      const timer = window.setTimeout(crackle, 500 + Math.random() * 2400)
      layer.timers.push(timer)
    }
    const timer = window.setTimeout(crackle, 400 + Math.random() * 900)
    layer.timers.push(timer)
  }

  stopAmbient(id) {
    const layer = this.layers.get(id)
    if (!layer) return
    layer.timers.forEach(timer => window.clearTimeout(timer))
    layer.oscillators.forEach(oscillator => {
      try { oscillator.stop() } catch { /* Oscillator may already have stopped. */ }
    })
    try { layer.source?.stop() } catch { /* Buffer source may already have stopped. */ }
    layer.gain?.disconnect()
    layer.filter?.disconnect()
    this.layers.delete(id)
  }

  setAmbientVolume(volume) {
    this.volume = Math.max(0, Math.min(100, Number(volume) || 0))
    const now = this.context?.currentTime || 0
    for (const [id, layer] of this.layers.entries()) {
      const base = id === 'soft-instrumental' ? 0.018 : ambientProfiles[id].volume
      layer.gain.gain.setTargetAtTime(base * (this.volume / 100), now, 0.08)
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted)
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 1, this.context.currentTime, 0.025)
    }
  }

  async playAlert(id) {
    if (id === 'none') return
    const context = await this.prepare()
    const patterns = {
      'gentle-bell': [{ frequency: 880, duration: 0.5 }, { frequency: 1174.66, duration: 0.7 }],
      'soft-chime': [{ frequency: 523.25, duration: 0.35 }, { frequency: 659.25, duration: 0.4 }, { frequency: 783.99, duration: 0.65 }],
      digital: [{ frequency: 880, duration: 0.12, type: 'square' }, { frequency: 660, duration: 0.16, type: 'square' }],
      'classic-alarm': [{ frequency: 740, duration: 0.22, type: 'triangle' }, { frequency: 880, duration: 0.22, type: 'triangle' }, { frequency: 740, duration: 0.22, type: 'triangle' }],
    }
    const notes = patterns[id]
    if (!notes) throw new Error('That timer sound is not supported.')
    let offset = 0
    notes.forEach(note => {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      const startAt = context.currentTime + offset
      oscillator.type = note.type || 'sine'
      oscillator.frequency.value = note.frequency
      gain.gain.setValueAtTime(0.0001, startAt)
      gain.gain.exponentialRampToValueAtTime(0.085, startAt + 0.025)
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + note.duration)
      oscillator.connect(gain)
      gain.connect(this.master)
      oscillator.start(startAt)
      oscillator.stop(startAt + note.duration + 0.02)
      offset += note.duration * 0.52
    })
  }

  async playCountdown() {
    const context = await this.prepare()
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    const now = context.currentTime
    oscillator.type = 'sine'
    oscillator.frequency.value = 740
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.035, now + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16)
    oscillator.connect(gain)
    gain.connect(this.master)
    oscillator.start(now)
    oscillator.stop(now + 0.18)
  }

  async close() {
    this.layers.forEach((_, id) => this.stopAmbient(id))
    if (this.context && this.context.state !== 'closed') await this.context.close()
    this.context = null
    this.master = null
    this.noiseBuffers.clear()
  }
}
