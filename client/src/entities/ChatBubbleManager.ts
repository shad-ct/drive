import type * as THREE from 'three';
import type { SceneEngine } from '../engine/SceneEngine';
import type { VisibleCarAnchor } from './RemoteCarManager';

interface ActiveBubble {
  senderId: string;
  senderName: string;
  text: string;
  expiresAt: number;
  el: HTMLDivElement;
}

export class ChatBubbleOverlay {
  private readonly container: HTMLElement;
  private readonly bubbles = new Map<string, ActiveBubble>();
  private readonly nameTags = new Map<string, HTMLDivElement>();
  private readonly screenOut = { x: 0, y: 0, visible: false };

  constructor(container: HTMLElement) {
    this.container = container;
  }

  public showBubble(
    senderId: string,
    senderName: string,
    text: string,
    durationMs = 5000
  ): void {
    const existing = this.bubbles.get(senderId);
    if (existing) {
      existing.el.remove();
      this.bubbles.delete(senderId);
    }

    const el = document.createElement('div');
    el.className = 'speech-bubble';
    el.innerHTML = `<span class="speech-sender"></span><span class="speech-text"></span>`;
    const senderEl = el.querySelector('.speech-sender');
    const textEl = el.querySelector('.speech-text');
    if (senderEl) senderEl.textContent = senderName;
    if (textEl) textEl.textContent = text;

    this.container.appendChild(el);
    this.bubbles.set(senderId, {
      senderId,
      senderName,
      text,
      expiresAt: performance.now() + durationMs,
      el,
    });
  }

  public update(
    engine: SceneEngine,
    playerAnchor: { id: string; worldPos: THREE.Vector3 },
    remoteAnchors: VisibleCarAnchor[]
  ): void {
    const now = performance.now();

    // Remove expired speech bubbles
    for (const [id, bubble] of this.bubbles.entries()) {
      if (now >= bubble.expiresAt) {
        bubble.el.remove();
        this.bubbles.delete(id);
      }
    }

    // Build lookup of all active car world anchors
    const anchorMap = new Map<string, THREE.Vector3>();
    anchorMap.set(playerAnchor.id, playerAnchor.worldPos);
    for (const r of remoteAnchors) {
      anchorMap.set(r.id, r.worldPos);
    }

    // Update nameplates for remote cars
    const activeRemoteIds = new Set<string>();
    for (const r of remoteAnchors) {
      activeRemoteIds.add(r.id);
      let tag = this.nameTags.get(r.id);
      if (!tag) {
        tag = document.createElement('div');
        tag.className = 'car-nametag';
        tag.textContent = r.name;
        this.container.appendChild(tag);
        this.nameTags.set(r.id, tag);
      } else {
        tag.textContent = r.name;
      }

      engine.projectToScreen(r.worldPos, this.screenOut);
      if (this.screenOut.visible) {
        tag.style.display = 'block';
        tag.style.transform = `translate(${Math.round(this.screenOut.x)}px, ${Math.round(
          this.screenOut.y
        )}px) translate(-50%, -100%)`;
      } else {
        tag.style.display = 'none';
      }
    }

    for (const [id, tag] of this.nameTags.entries()) {
      if (!activeRemoteIds.has(id)) {
        tag.remove();
        this.nameTags.delete(id);
      }
    }

    // Update floating speech bubbles above sender cars
    for (const bubble of this.bubbles.values()) {
      const worldPos = anchorMap.get(bubble.senderId);
      if (!worldPos) {
        bubble.el.style.display = 'none';
        continue;
      }
      engine.projectToScreen(worldPos, this.screenOut);
      if (!this.screenOut.visible) {
        bubble.el.style.display = 'none';
        continue;
      }
      const remaining = bubble.expiresAt - now;
      bubble.el.style.display = 'flex';
      bubble.el.style.opacity = remaining < 700 ? String(Math.max(0, remaining / 700)) : '1';
      bubble.el.style.transform = `translate(${Math.round(this.screenOut.x)}px, ${Math.round(
        this.screenOut.y - 22
      )}px) translate(-50%, -100%)`;
    }
  }
}

