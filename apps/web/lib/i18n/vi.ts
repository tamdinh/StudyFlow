export const vi = {
  app: {
    name: "StudyFlow",
    description: "Nền tảng thi và học tập trực tuyến dành cho gia đình, giáo viên và học sinh.",
  },
  home: {
    status:
      "Bạn có thể tạo tài khoản và hồ sơ học sinh ngay bây giờ. Tính năng làm bài thi đang được xây dựng.",
  },
  nav: {
    label: "Điều hướng chính",
    dashboard: "Tổng quan",
    learn: "Trang học",
    account: "Tài khoản",
    signOut: "Đăng xuất",
  },
  auth: {
    login: {
      title: "Đăng nhập",
      submit: "Đăng nhập",
      forgot: "Quên mật khẩu?",
      noAccount: "Chưa có tài khoản?",
    },
    register: {
      title: "Tạo tài khoản",
      submit: "Tạo tài khoản",
      hasAccount: "Đã có tài khoản?",
      roleLegend: "Bạn là",
      childHint:
        "Con bạn không có email? Hãy đăng ký với vai trò phụ huynh rồi thêm hồ sơ cho con.",
    },
    checkEmail: {
      title: "Kiểm tra email của bạn",
      confirm: (email: string) =>
        `Chúng tôi đã gửi liên kết xác nhận đến ${email}. Hãy mở liên kết trên trình duyệt này để kích hoạt tài khoản.`,
      confirmExisting: "Nếu email này đã có tài khoản, bạn sẽ không nhận được thư mới.",
      reset: (email: string) =>
        `Nếu ${email} có tài khoản, bạn sẽ nhận được liên kết đặt lại mật khẩu. Hãy mở liên kết trên trình duyệt này.`,
      resend: "Gửi lại email xác nhận",
      resent: "Đã gửi lại email xác nhận.",
      backToLogin: "Về trang đăng nhập",
    },
    forgot: {
      title: "Đặt lại mật khẩu",
      description: "Nhập email của bạn để nhận liên kết đặt lại mật khẩu.",
      submit: "Gửi liên kết",
    },
    reset: {
      title: "Đặt mật khẩu mới",
      submit: "Lưu mật khẩu mới",
    },
    notices: {
      confirmFailed:
        "Không thể đăng nhập bằng liên kết này. Nếu bạn vừa xác nhận email, hãy đăng nhập bằng mật khẩu. Nếu chưa, hãy đăng nhập để nhận email xác nhận mới.",
      resetFailed:
        "Liên kết đặt lại mật khẩu đã hết hạn, đã được dùng hoặc được mở trên trình duyệt khác. Hãy yêu cầu liên kết mới.",
    },
    errors: {
      invalidCredentials: "Email hoặc mật khẩu không đúng.",
      emailNotConfirmed: "Email này chưa được xác nhận. Hãy mở liên kết trong email của chúng tôi.",
      emailExists: "Email này đã có tài khoản. Hãy đăng nhập hoặc đặt lại mật khẩu.",
      emailRejected: "Không thể gửi thư đến địa chỉ email này. Hãy kiểm tra lại địa chỉ.",
      weakPassword: "Mật khẩu này quá dễ đoán. Hãy chọn mật khẩu khác.",
      samePassword: "Mật khẩu mới phải khác mật khẩu hiện tại.",
      tooManyAttempts: "Bạn đã thử quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.",
      signupDisabled: "Hiện chưa thể tạo tài khoản mới.",
    },
  },
  roles: {
    parent: "Phụ huynh",
    teacher: "Giáo viên",
    student: "Học sinh",
    parentHint: "Quản lý hồ sơ và việc học của con",
    teacherHint: "Soạn câu hỏi và đề thi",
    studentHint: "Làm bài với email của riêng mình",
  },
  fields: {
    displayName: "Họ và tên",
    studentName: "Tên học sinh",
    email: "Email",
    password: "Mật khẩu",
    newPassword: "Mật khẩu mới",
    passwordHint: "Ít nhất 8 ký tự.",
    gradeLevel: "Lớp",
    noGrade: "Chưa chọn",
  },
  validation: {
    nameRequired: "Vui lòng nhập tên.",
    nameTooLong: "Tên dài tối đa 80 ký tự.",
    email: "Vui lòng nhập địa chỉ email hợp lệ.",
    passwordRequired: "Vui lòng nhập mật khẩu.",
    passwordTooShort: "Mật khẩu cần ít nhất 8 ký tự.",
    passwordTooLong: "Mật khẩu quá dài.",
    role: "Vui lòng chọn vai trò.",
    grade: "Vui lòng chọn lớp từ 1 đến 12.",
  },
  form: {
    failed: "Không lưu được. Vui lòng thử lại.",
    requestFailed: "Không thực hiện được. Hãy kiểm tra kết nối mạng rồi thử lại.",
    save: "Lưu thay đổi",
    saved: "Đã lưu thay đổi.",
    cancel: "Hủy",
  },
  dashboard: {
    title: "Tổng quan",
    greeting: (name: string) => `Xin chào, ${name}`,
    children: "Hồ sơ của các con",
    addChild: "Thêm hồ sơ học sinh",
    noChildren: "Chưa có hồ sơ nào",
    noChildrenHint:
      "Mỗi con có một hồ sơ riêng. Con không cần email: con học ngay từ tài khoản của bạn.",
    openLearn: "Mở trang học",
    edit: "Sửa hồ sơ",
    teaching: "Giảng dạy",
    teachingHint:
      "Chưa thể thêm nhóm học và học sinh cho giáo viên. Tính năng này đang được xây dựng.",
  },
  students: {
    newTitle: "Thêm hồ sơ học sinh",
    editTitle: "Sửa hồ sơ học sinh",
    create: "Thêm hồ sơ",
    familyName: (name: string) => `Gia đình ${name}`,
    grade: (level: number) => `Lớp ${level}`,
    noGrade: "Chưa chọn lớp",
    delete: "Xóa hồ sơ",
    deleteTitle: (name: string) => `Xóa hồ sơ của ${name}?`,
    deleteHint: "Hồ sơ sẽ bị xóa vĩnh viễn và không thể khôi phục.",
    ownLogin: "Có tài khoản riêng",
  },
  learn: {
    title: (name: string) => `Trang học của ${name}`,
    managed: "Bạn đang mở trang này từ tài khoản phụ huynh.",
    back: "Về trang phụ huynh",
    assignments: "Bài được giao",
    noAssignments: "Chưa có bài nào. Tính năng làm bài đang được xây dựng.",
  },
  account: {
    title: "Tài khoản",
    roles: "Vai trò",
    password: "Mật khẩu",
    changePassword: "Đổi mật khẩu",
  },
  notFound: {
    title: "Không tìm thấy trang",
    description: "Địa chỉ này không tồn tại hoặc trang đã được chuyển đi.",
    action: "Về trang chủ",
  },
  error: {
    title: "Đã xảy ra lỗi",
    description: "Trang không tải được. Vui lòng thử lại sau ít phút.",
    action: "Tải lại trang",
  },
};
