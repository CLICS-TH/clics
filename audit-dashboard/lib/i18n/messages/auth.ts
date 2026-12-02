// The Portal's handoff pages: /login, /forgot, /reset.
import type { MsgGroup } from '../types';

export const auth = {
  eyebrow: { th: 'Audit Dashboard', en: 'Audit Dashboard' },
  login: {
    failed: { th: 'เข้าสู่ระบบไม่สำเร็จ', en: 'Sign-in failed.' },
    unreachable: { th: 'เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', en: 'Could not reach the server.' },
    backToPortal: { th: 'กลับไปหน้าเข้าสู่ระบบ', en: 'Back to the sign-in portal' },
    signingIn: { th: 'กำลังเข้าสู่ระบบ…', en: 'Signing you in…' },
    redirecting: { th: 'กำลังนำไปยังหน้าเข้าสู่ระบบ…', en: 'Redirecting to sign-in…' },
  },
  forgot: {
    subtitle: { th: 'ตั้งรหัสผ่านใหม่', en: 'Reset your password' },
    invalidEmail: { th: 'กรุณากรอกอีเมลที่ถูกต้อง', en: 'Please enter a valid email.' },
    sent: { th: 'หากมีบัญชีที่ใช้อีเมลนี้ เราได้ส่งลิงก์ตั้งรหัสผ่านให้แล้ว', en: 'If an account exists for that email, a reset link is on its way. Check your inbox.' },
    backToLogin: { th: '← กลับไปเข้าสู่ระบบ', en: '← Back to login' },
    intro: { th: 'กรอกอีเมลของคุณ เราจะส่งลิงก์สำหรับตั้งรหัสผ่านใหม่', en: "Enter your email and we'll send a reset link." },
    email: { th: 'อีเมล', en: 'Email' },
    sending: { th: 'กำลังส่ง...', en: 'Sending...' },
    send: { th: 'ส่งลิงก์ตั้งรหัสผ่าน', en: 'Send reset link' },
  },
  reset: {
    subtitle: { th: 'ตั้งรหัสผ่านใหม่', en: 'Set a new password' },
    notConfigured: { th: 'การตั้งรหัสผ่านยังไม่ถูกตั้งค่าในระบบนี้', en: 'Password reset is not configured for this deployment.' },
    invalidLink: { th: 'ลิงก์ไม่ถูกต้องหรือหมดอายุ กรุณาขอลิงก์ใหม่', en: 'This reset link is invalid or expired. Please request a new one.' },
    rule: { th: 'รหัสผ่านต้องยาว ≥ 10 ตัว และมีทั้งตัวอักษรและตัวเลข', en: 'Password must be 10+ chars with a letter and a digit.' },
    mismatch: { th: 'รหัสผ่านไม่ตรงกัน', en: 'Passwords do not match.' },
    saveFailed: { th: 'ไม่สามารถบันทึกได้ กรุณาลองใหม่', en: 'Could not save. Please try again.' },
    verifying: { th: 'กำลังตรวจสอบลิงก์…', en: 'Verifying link…' },
    requestNew: { th: 'ขอลิงก์ใหม่', en: 'Request a new link' },
    newPassword: { th: 'รหัสผ่านใหม่', en: 'New password' },
    confirmPassword: { th: 'ยืนยันรหัสผ่าน', en: 'Confirm password' },
    hidePassword: { th: 'ซ่อนรหัสผ่าน', en: 'Hide password' },
    showPassword: { th: 'แสดงรหัสผ่าน', en: 'Show password' },
    saving: { th: 'กำลังบันทึก...', en: 'Saving...' },
    save: { th: 'บันทึกรหัสผ่านใหม่', en: 'Save new password' },
    success: { th: 'ตั้งรหัสผ่านใหม่เรียบร้อยแล้ว', en: 'Your password has been updated.' },
    goToLogin: { th: 'ไปเข้าสู่ระบบ', en: 'Go to login' },
  },
} as const satisfies MsgGroup;
