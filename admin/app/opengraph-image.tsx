import { ImageResponse } from 'next/og';

export const alt = 'Mistri: roadside mechanic help in Bangladesh';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: 80,
        background: '#0B251E',
        color: '#FFFFFF',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 20, fontSize: 44 }}>
        <div style={{ width: 24, height: 56, background: '#F59E0B', borderRadius: 6 }} />
        Mistri
      </div>
      <div style={{ display: 'flex', fontSize: 88, lineHeight: 1.1, maxWidth: 800 }}>
        Broken down? Get a mechanic to where you are.
      </div>
      <div style={{ display: 'flex', fontSize: 34, color: '#A7D7C5' }}>
        Roadside help for cars, bikes, CNGs and trucks in Bangladesh
      </div>
    </div>,
    size,
  );
}
