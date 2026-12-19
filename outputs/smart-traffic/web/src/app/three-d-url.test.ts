import { describe, expect, it } from 'vitest';
import { DEFAULT_3D_BASE, ThreeDBaseError, isSafe3dBase, resolve3dUrl } from '../routes/three-d-url';

describe('đường dẫn 3D', () => {
  it('mặc định ghép đủ v, app và region', () => {
    expect(resolve3dUrl()).toBe('/hcmc-poc/webgpu-materials-24.html?v=32a&app=smart&region=bac');
    expect(resolve3dUrl(DEFAULT_3D_BASE)).toBe('/hcmc-poc/webgpu-materials-24.html?v=32a&app=smart&region=bac');
  });

  it('thay chuỗi truy vấn trong base bằng bộ tham số chuẩn', () => {
    expect(() => resolve3dUrl('/hcmc-poc/webgpu-materials-24.html?debug=1')).toThrow(ThreeDBaseError);
  });

  it('nhận URL tuyệt đối cùng origin', () => {
    expect(resolve3dUrl('https://smtf.example/hcmc-poc/webgpu-materials-24.html', 'https://smtf.example')).toBe(
      'https://smtf.example/hcmc-poc/webgpu-materials-24.html?v=32a&app=smart&region=bac'
    );
  });

  it('từ chối URL ngoài base 3D hoặc giao thức lạ', () => {
    expect(() => resolve3dUrl('https://evil.example/hcmc-poc/webgpu-materials-24.html')).toThrow(ThreeDBaseError);
    expect(() => resolve3dUrl('https://evil.example/hcmc-poc/webgpu-materials-24.html', 'https://smtf.example')).toThrow(ThreeDBaseError);
    expect(() => resolve3dUrl('javascript:alert(1)')).toThrow(ThreeDBaseError);
    expect(() => resolve3dUrl('/khac/trang.html')).toThrow(ThreeDBaseError);
    expect(() => resolve3dUrl('//evil.example/hcmc-poc/webgpu-materials-24.html')).toThrow(ThreeDBaseError);
    expect(isSafe3dBase('/hcmc-poc/webgpu-materials-24.html?x=1')).toBe(false);
  });
});
