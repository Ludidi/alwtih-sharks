import { create } from "zustand"
export const useVoiceOwner = create<{ owner: AbortController | null }>(() => ({ owner: null }))
export function claimVoice(controller: AbortController) {
  if (useVoiceOwner.getState().owner) return false
  useVoiceOwner.setState({ owner: controller })
  return true
}
export function releaseVoice(controller: AbortController) {
  if (useVoiceOwner.getState().owner === controller) useVoiceOwner.setState({ owner: null })
}
export const errors: Record<string, [string, string]> = {
  monitor: ["所选屏幕已不可用，请重新选择屏幕。", "Selected display unavailable. Choose a display again."],
  accessibility: [
    "请在系统设置 → 隐私与安全性 → 辅助功能中允许 ALwith Sharks，再重新开启操控。",
    "Allow ALwith Sharks in Privacy & Security → Accessibility, then restart Drive.",
  ],
  display: [
    "无法共享画面，请检查系统的屏幕录制权限。",
    "Cannot share the selected surface. Check screen recording permissions.",
  ],
  isolation: [
    "无法创建临时内存空间，已停止共享。Windows 需要系统可识别的内存盘。",
    "Sharing stopped. Private memory unavailable. Windows requires a RAM drive.",
  ],
  cleanup: [
    "未能确认临时数据已清除，请退出应用并检查 Sharks 内存盘。",
    "Could not confirm cleanup. Quit and check the Sharks memory volume.",
  ],
  account: ["请先登录 Codex，再开启 Sharks Live。", "Sign in to Codex before starting Sharks Live."],
  archive: ["无法保存画面，共享已停止。", "Could not save images. Sharing stopped."],
  "not-allowed": [
    "请检查麦克风和语音服务权限。",
    "Allow microphone and speech recognition in system settings.",
  ],
  "service-not-allowed": ["系统听写未启用或不可用。", "System dictation is disabled or unavailable."],
  "audio-capture": ["无法访问麦克风，请检查设备与权限。", "Check your microphone and permissions."],
  "no-speech": ["没有听到语音。", "No speech detected."],
  network: ["语音识别网络连接失败。", "Speech recognition network error."],
  edited: ["草稿已更改，已停止听写。", "Draft changed. Dictation stopped."],
  unsupported: ["当前系统不支持此语音功能。", "Voice mode unavailable on this system."],
  connection: [
    "实时通话失败，请检查连接及账号的语音权限。",
    "Check your connection and account access to realtime voice.",
  ],
  timeout: ["实时通话连接超时。", "Realtime connection timed out."],
  turn: ["语音问答已中断，请检查当前会话。", "Voice chat interrupted. Check the conversation."],
  action: ["会话需要你确认，语音问答已结束。", "Voice chat ended for a pending action."],
  busy: ["当前会话忙，请等待回复完成。", "Wait for the current response."],
  playback: ["无法播放回答，请检查音频输出。", "Audio playback failed."],
  "stop-failed": ["已关闭麦克风，未能确认服务端停止。", "Microphone closed. Server stop not confirmed."],
}
