import React, { useState } from 'react';
import { soundService } from '../services/sound';
import { StorageService } from '../services/storage';
import { Settings, Volume2, VolumeX, RotateCcw, HelpCircle, X, Aperture } from 'lucide-react';
import { eventBus } from '../game/EventBus';
import type { GraphicsSettings } from '../game3d/core/QualityManager';

const qualityLevels = [
  ['low', 'Thấp'], ['medium', 'Trung bình'], ['high', 'Cao'],
] as const;
const cameraModes = [
  ['isometric3d', 'Kiếm Hiệp 3D'], ['thirdPerson', 'Vai Nhân Vật'], ['tactical', 'Toàn Cảnh'],
] as const;

interface SettingsModalProps {
  graphics: GraphicsSettings;
  onResetProgress: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ graphics, onResetProgress, onClose }) => {
  const [muted, setMuted] = useState(soundService.isMuted);
  const [confirmReset, setConfirmReset] = useState(false);

  const toggleSound = () => {
    soundService.isMuted = !soundService.isMuted;
    setMuted(soundService.isMuted);
    if (!soundService.isMuted) {
      soundService.playClick();
    }
  };

  const handleReset = () => {
    StorageService.clearProfile();
    onResetProgress();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fadeIn">
      <div role="dialog" aria-modal="true" aria-labelledby="settings-title"
        onKeyDown={e => { if (e.key === 'Escape') confirmReset ? setConfirmReset(false) : onClose(); }}
        className="game-settings relative w-full max-h-full overflow-y-auto overscroll-contain max-w-md bg-stone-900/95 border-2 border-amber-600/70 rounded-2xl shadow-2xl p-5 sm:p-6 text-stone-100 flex flex-col gap-4">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-stone-950 border border-amber-500/50 flex items-center justify-center text-amber-400">
              <Settings className="w-4 h-4" />
            </div>
            <h3 id="settings-title" className="font-bold text-amber-200 text-base">
              Cài Đặt Hệ Thống
            </h3>
          </div>

          <button
            autoFocus
            aria-label="Đóng cài đặt"
            onClick={onClose}
            className="p-1 rounded-lg text-stone-400 hover:text-stone-100 hover:bg-stone-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Settings options */}
        <div className="space-y-3">
          {/* Sound Toggle */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-stone-950/70 border border-stone-800">
            <div className="flex items-center gap-2.5">
              {muted ? (
                <VolumeX className="w-5 h-5 text-red-400" />
              ) : (
                <Volume2 className="w-5 h-5 text-amber-400" />
              )}
              <div>
                <span className="text-xs font-bold text-stone-200 block">Âm Thanh Hiệu Ứng (SFX)</span>
                <span className="text-[10px] text-stone-400">Tiếng kiếm chém, trúng đòn, chuông đồng</span>
              </div>
            </div>

            <button
              aria-label="Âm thanh hiệu ứng"
              aria-pressed={!muted}
              onClick={toggleSound}
              className={`min-h-10 shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                muted
                  ? 'bg-stone-800 text-stone-400 border border-stone-700'
                  : 'bg-amber-600 text-stone-950'
              }`}
            >
              {muted ? 'Đang Tắt' : 'Đang Bật'}
            </button>
          </div>

          {/* The world persists these choices in the separate graphics key.
              Camera hotkeys report through the same state as the selectors. */}
          <section className="rounded-xl border border-amber-400/20 bg-stone-950/70 p-3 text-xs">
            <h4 className="mb-3 flex items-center gap-2 font-bold text-amber-300">
              <Aperture size={16} /> Đồ Họa &amp; Camera 3D
            </h4>
            <fieldset>
              <legend className="mb-1 text-stone-200">Chất lượng 3D</legend>
              <div className="graphics-options">
                {qualityLevels.map(([value, label]) => (
                  <button key={value} aria-pressed={graphics.quality === value}
                    onClick={() => eventBus.emit('setQualityLevel', value)}>{label}</button>
                ))}
              </div>
            </fieldset>
            <fieldset className="mt-3">
              <legend className="mb-1 text-stone-200">Góc nhìn camera</legend>
              <div className="graphics-options">
                {cameraModes.map(([value, label]) => (
                  <button key={value} aria-pressed={graphics.cameraMode === value}
                    onClick={() => eventBus.emit('setCameraMode', value)}>{label}</button>
                ))}
              </div>
            </fieldset>
            <button type="button" role="switch" aria-checked={graphics.showFps}
              className="mt-2 flex min-h-11 w-full items-center justify-between gap-3"
              onClick={() => eventBus.emit('setShowFps', !graphics.showFps)}>
              <span>Hiển thị FPS</span>
              <span aria-hidden="true" className={`w-11 rounded-full p-1 ${graphics.showFps ? 'bg-amber-300' : 'bg-stone-600'}`}>
                <span className={`block size-4 rounded-full transition-transform ${graphics.showFps ? 'translate-x-5 bg-stone-950' : 'bg-white'}`} />
              </span>
            </button>
          </section>

          {/* Guide / Controls */}
          <div className="p-3 rounded-xl bg-stone-950/70 border border-stone-800 space-y-1.5 text-xs">
            <span className="font-bold text-amber-300 flex items-center gap-1.5">
              <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
              Hướng Dẫn Thao Tác:
            </span>
            <ul className="text-stone-300 text-[11px] space-y-1 list-disc list-inside">
              <li><b>Máy tính:</b> Dùng WASD hoặc mũi tên để di chuyển, giữ <b>Shift</b> để chạy. Nhấn <b>E</b> để tương tác, <b>Tab</b> hoặc <b>Q</b> để đổi mục tiêu.</li>
              <li><b>Camera:</b> Giữ chuột phải và kéo để xoay, cuộn để thu phóng. Nhấn <b>C</b> để đổi góc nhìn, <b>R</b> để hướng về Bắc và <b>M</b> để xem bản đồ.</li>
              <li><b>Điện thoại:</b> Kéo cần bên trái để đi, vuốt trên cảnh để xoay góc nhìn. Chạm nhân vật hoặc nút vàng bên phải để tương tác.</li>
              <li><b>Chiến đấu:</b> Trả lời đúng trong vòng 3 giây để kích hoạt <b>Bạo Kích (Critical)</b>!</li>
              <li><b>Cổng Boss:</b> Tự động mở khi tiến độ Unit đạt từ <b>70%</b> trở lên.</li>
            </ul>
          </div>

          {/* Reset Save Progress */}
          <div className="pt-2 border-t border-stone-800">
            {!confirmReset ? (
              <button
                onClick={() => setConfirmReset(true)}
                className="w-full py-2.5 px-4 rounded-xl bg-red-950/40 hover:bg-red-900/60 border border-red-800/60 text-red-300 text-xs font-bold flex items-center justify-center gap-2 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Xóa Tiến Độ &amp; Chơi Lại Từ Đầu</span>
              </button>
            ) : (
              <div className="bg-red-950/70 border border-red-600 rounded-xl p-3 text-center space-y-2">
                <span className="text-xs text-red-200 font-bold block">
                  Xác nhận xóa toàn bộ tiến độ chơi thử?
                </span>
                <div className="flex gap-2">
                  <button
                    onClick={handleReset}
                    className="flex-1 py-1.5 px-3 rounded-lg bg-red-600 hover:bg-red-500 text-stone-950 font-bold text-xs"
                  >
                    Xác Nhận Xóa
                  </button>
                  <button
                    onClick={() => setConfirmReset(false)}
                    className="flex-1 py-1.5 px-3 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-300 text-xs font-semibold"
                  >
                    Hủy
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
