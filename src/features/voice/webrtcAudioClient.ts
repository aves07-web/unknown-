import { IceServerDTO, VoiceSignalPayload } from '../../domain';

export type MicPermissionStatus = 'IDLE' | 'GRANTED' | 'DENIED' | 'UNAVAILABLE';

export interface WebRtcAudioClientCallbacks {
  onIceCandidate: (candidateJson: string) => void;
  onConnectionStateChange: (state: RTCPeerConnectionState) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onMicStatusChange: (status: MicPermissionStatus) => void;
}

/**
 * Low-cost P2P-first WebRTC audio client.
 * - Audio-only (`video: false`), zero call recording.
 * - Uses public STUN + optional short-lived TURN credentials provided per-call.
 * - Properly releases all MediaStreamTracks and RTCPeerConnection handles on dispose().
 */
export class WebRtcAudioClient {
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private pendingRemoteCandidates: RTCIceCandidateInit[] = [];
  private disposed = false;
  private callbacks: WebRtcAudioClientCallbacks;

  constructor(callbacks: WebRtcAudioClientCallbacks) {
    this.callbacks = callbacks;
  }

  async initialize(iceServers: IceServerDTO[]): Promise<void> {
    if (this.disposed || typeof RTCPeerConnection === 'undefined') {
      return;
    }

    const rtcIceServers: RTCIceServer[] = iceServers.map((s) => ({
      urls: s.urls,
      ...(s.username ? { username: s.username } : {}),
      ...(s.credential ? { credential: s.credential } : {}),
    }));

    const pc = new RTCPeerConnection({ iceServers: rtcIceServers });
    this.pc = pc;

    pc.onicecandidate = (event) => {
      if (this.disposed || !event.candidate) return;
      this.callbacks.onIceCandidate(JSON.stringify(event.candidate.toJSON()));
    };

    pc.onconnectionstatechange = () => {
      if (this.disposed) return;
      this.callbacks.onConnectionStateChange(pc.connectionState);
    };

    pc.ontrack = (event) => {
      if (this.disposed) return;
      const remoteStream = event.streams[0];
      if (remoteStream) {
        this.callbacks.onRemoteStream(remoteStream);
      }
    };

    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function'
    ) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        if (this.disposed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        this.localStream = stream;
        this.callbacks.onMicStatusChange('GRANTED');
        for (const track of stream.getAudioTracks()) {
          pc.addTrack(track, stream);
        }
      } catch {
        this.callbacks.onMicStatusChange('DENIED');
      }
    } else {
      this.callbacks.onMicStatusChange('UNAVAILABLE');
    }
  }

  async createOfferSdp(): Promise<string | null> {
    if (this.disposed || !this.pc) return null;
    try {
      const offer = await this.pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: false,
      });
      await this.pc.setLocalDescription(offer);
      return offer.sdp ?? null;
    } catch {
      return null;
    }
  }

  async handleIncomingSignal(signal: VoiceSignalPayload): Promise<string | null> {
    if (this.disposed || !this.pc) return null;

    if (signal.type === 'OFFER' && signal.sdp) {
      await this.pc.setRemoteDescription(
        new RTCSessionDescription({ type: 'offer', sdp: signal.sdp })
      );
      await this.flushRemoteCandidates();
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      return answer.sdp ?? null;
    }

    if (signal.type === 'ANSWER' && signal.sdp) {
      if (this.pc.signalingState === 'have-local-offer') {
        await this.pc.setRemoteDescription(
          new RTCSessionDescription({ type: 'answer', sdp: signal.sdp })
        );
        await this.flushRemoteCandidates();
      }
      return null;
    }

    if (signal.type === 'ICE_CANDIDATE' && signal.candidateJson) {
      try {
        const parsed = JSON.parse(signal.candidateJson) as RTCIceCandidateInit;
        if (this.pc.remoteDescription) {
          await this.pc.addIceCandidate(new RTCIceCandidate(parsed));
        } else {
          this.pendingRemoteCandidates.push(parsed);
        }
      } catch {
        // Ignore malformed ICE candidate
      }
    }

    return null;
  }

  private async flushRemoteCandidates(): Promise<void> {
    if (!this.pc || !this.pc.remoteDescription) return;
    const queue = this.pendingRemoteCandidates;
    this.pendingRemoteCandidates = [];
    for (const candidate of queue) {
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale candidate
      }
    }
  }

  setMuted(muted: boolean): void {
    if (!this.localStream) return;
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = !muted;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pendingRemoteCandidates = [];

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        track.stop();
      }
      this.localStream = null;
    }

    if (this.pc) {
      try {
        this.pc.onicecandidate = null;
        this.pc.onconnectionstatechange = null;
        this.pc.ontrack = null;
        this.pc.getSenders().forEach((sender) => {
          sender.track?.stop();
        });
        this.pc.close();
      } catch {
        // Ignore close errors
      }
      this.pc = null;
    }
  }
}
