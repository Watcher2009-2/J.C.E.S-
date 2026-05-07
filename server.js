const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir);
}

const saveVisitorRecords = () => {
  fs.writeFileSync(path.join(dataDir, 'visitorRecords.json'), JSON.stringify(visitorRecords, null, 2));
};

const loadVisitorRecords = () => {
  const filePath = path.join(dataDir, 'visitorRecords.json');
  if (fs.existsSync(filePath)) {
    visitorRecords = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  }
};

const saveSignIns = () => {
  fs.writeFileSync(path.join(dataDir, 'signIns.json'), JSON.stringify(signIns, null, 2));
};

const loadSignIns = () => {
  const filePath = path.join(dataDir, 'signIns.json');
  if (fs.existsSync(filePath)) {
    try {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (typeof data === 'object' && data !== null) {
        signIns = data;
      } else {
        signIns = {};
      }
    } catch (e) {
      console.error('Error loading signIns:', e);
      signIns = {};
    }
  }
};

const app = express();
app.use(cors({ origin: true, methods: ['GET', 'POST'], credentials: true }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: true,
    methods: ['GET', 'POST'],
    credentials: true
  }
});

const announcements = [
  { id: 1, title: '待发布', content: '待发布' },
  { id: 2, title: '待发布', content: '待发布' },
  { id: 3, title: '待发布', content: '待发布' }
];
const posts = [
  {
    id: 1,
    title: '欢迎加入佳木斯人民公社',
    content: '这里是我们的社团交流平台，大家可以发布活动报名、心得经验和服务建议。',
    author: '社团管理',
    role: '管理员',
    time: '2026-04-11 10:00',
    comments: []
  },
  {
    id: 2,
    title: '下周团建活动通知',
    content: '下周将组织一次红色教育参观活动，具体时间与集合地点请随时关注公告。',
    author: '组织委员',
    role: '管理员',
    time: '2026-04-09 14:20',
    comments: []
  }
];
const visitorRecords = [];
const signIns = {}; // username: [dates in YYYY-MM-DD]
let promoImage = null;
const users = [
  { username: 'watcher', password: '789jwy221', role: '管理员', title: '' },
  { username: 'shaoshuai', password: 'jms002', role: '成员', title: '' }
];

// Load data on startup
loadVisitorRecords();
loadSignIns();

const getConsecutiveDays = (dates) => {
  if (!Array.isArray(dates) || dates.length === 0) return 0;
  const sortedDates = dates.filter(d => typeof d === 'string').sort((a, b) => new Date(b) - new Date(a));
  if (sortedDates.length === 0) return 0;
  let count = 1;
  const today = new Date().toISOString().split('T')[0];
  if (sortedDates[0] !== today) return 0; // Must sign in today
  for (let i = 1; i < sortedDates.length; i++) {
    const prev = new Date(sortedDates[i - 1]);
    const curr = new Date(sortedDates[i]);
    const diff = (prev - curr) / (1000 * 60 * 60 * 24);
    if (diff === 1) {
      count++;
    } else {
      break;
    }
  }
  return count;
};

const getLeaderboard = () => {
  const leaderboard = Object.keys(signIns).map(username => {
    const days = getConsecutiveDays(signIns[username]);
    return { username, days };
  }).filter(item => item.days > 0).sort((a, b) => b.days - a.days);
  return leaderboard;
};

const getTitle = (rank) => {
  if (rank === 1) return '正社级';
  if (rank === 2) return '副社级';
  if (rank >= 3 && rank <= 10) return '社员';
  return '';
};

const updateTitles = () => {
  const leaderboard = getLeaderboard();
  leaderboard.forEach((item, index) => {
    const user = users.find(u => u.username === item.username);
    if (user) {
      user.title = getTitle(index + 1);
    }
  });
  // Reset others
  users.forEach(user => {
    if (!leaderboard.some(item => item.username === user.username)) {
      user.title = '';
    }
  });
};

updateTitles();

app.use(express.static(__dirname));

io.on('connection', (socket) => {
  socket.emit('data', { announcements, posts, visitorRecords, promoImage, leaderboard: getLeaderboard() });

  socket.on('requestData', () => {
    socket.emit('data', { announcements, posts, visitorRecords, promoImage, leaderboard: getLeaderboard() });
  });

  socket.on('login', ({ username, password }, callback) => {
    const user = users.find((u) => u.username === username && u.password === password);
    if (!user) {
      callback({ success: false, error: '账号或密码错误。' });
      return;
    }
    socket.data.user = { username: user.username, role: user.role, title: user.title };
    callback({ success: true, user: socket.data.user });
  });

  const getSafeUsers = () => users.map(({ username, role, title }) => ({ username, role, title }));

  socket.on('restoreUser', ({ username, role }, callback) => {
    const user = users.find((u) => u.username === username && u.role === role);
    if (!user) {
      callback({ success: false });
      return;
    }
    socket.data.user = { username: user.username, role: user.role, title: user.title };
    callback({ success: true, user: socket.data.user });
  });

  socket.on('getUsers', (_, callback) => {
    if (!socket.data.user) {
      callback({ success: false, users: [] });
      return;
    }
    callback({ success: true, users: getSafeUsers() });
  });

  socket.on('uploadPromoImage', ({ imageData, imageName, imageSize }, callback) => {
    if (!socket.data.user || socket.data.user.role !== '管理员') {
      callback({ success: false, error: '只有管理员可以上传宣传图片。' });
      return;
    }
    if (!imageData || !imageName || !imageSize) {
      callback({ success: false, error: '上传数据不完整。' });
      return;
    }
    if (typeof imageSize !== 'number' || imageSize > 5 * 1024 * 1024) {
      callback({ success: false, error: '图片大小不能超过5M。' });
      return;
    }
    if (!imageData.startsWith('data:image/')) {
      callback({ success: false, error: '仅支持图片文件上传。' });
      return;
    }
    promoImage = {
      imageData,
      imageName,
      imageSize,
      uploader: socket.data.user.username,
      time: new Date().toLocaleString('zh-CN', { hour12: false })
    };
    io.emit('promoImageUpdated', promoImage);
    callback({ success: true });
  });

  socket.on('createUser', ({ username, password, role }, callback) => {
    if (!socket.data.user || socket.data.user.role !== '管理员') {
      callback({ success: false, error: '只有管理员可以创建账号。' });
      return;
    }
    if (!username || !password || !role) {
      callback({ success: false, error: '用户名、密码和账号类型不能为空。' });
      return;
    }
    if (users.some((u) => u.username === username)) {
      callback({ success: false, error: '该用户名已存在。' });
      return;
    }
    const allowedRoles = ['管理员', '成员', '访客'];
    if (!allowedRoles.includes(role)) {
      callback({ success: false, error: '账号类型无效。' });
      return;
    }
    users.push({ username, password, role });
    io.emit('userListUpdated', getSafeUsers());
    callback({ success: true });
  });

  socket.on('deleteUser', ({ username }, callback) => {
    if (!socket.data.user || socket.data.user.role !== '管理员') {
      callback({ success: false, error: '只有管理员可以删除账号。' });
      return;
    }
    if (!username) {
      callback({ success: false, error: '请选择要删除的用户名。' });
      return;
    }
    if (username === socket.data.user.username) {
      callback({ success: false, error: '不能删除当前登录账号。' });
      return;
    }
    const index = users.findIndex((u) => u.username === username);
    if (index === -1) {
      callback({ success: false, error: '账号不存在。' });
      return;
    }
    users.splice(index, 1);
    io.emit('userListUpdated', getSafeUsers());
    callback({ success: true });
  });

  socket.on('newVisitor', ({ name }, callback) => {
    if (!name || !name.trim()) {
      callback({ success: false, error: '姓名不能为空。' });
      return;
    }
    const now = new Date().toLocaleString('zh-CN', { hour12: false });
    visitorRecords.unshift({ name: name.trim(), time: now });
    saveVisitorRecords();
    io.emit('visitorsUpdated', visitorRecords);
    callback({ success: true });
  });

  socket.on('signIn', (callback) => {
    if (!socket.data.user) {
      callback({ success: false, error: '请先登录。' });
      return;
    }
    const username = socket.data.user.username;
    const today = new Date().toISOString().split('T')[0];
    if (!signIns[username]) {
      signIns[username] = [];
    }
    if (signIns[username].includes(today)) {
      callback({ success: false, error: '今日已签到。' });
      return;
    }
    signIns[username].push(today);
    saveSignIns();
    updateTitles();
    io.emit('leaderboardUpdated', getLeaderboard());
    io.emit('userListUpdated', getSafeUsers());
    callback({ success: true });
  });

  socket.on('deletePost', ({ postId }, callback) => {
    if (!socket.data.user) {
      callback({ success: false, error: '请先登录再删除帖子。' });
      return;
    }
    const postIndex = posts.findIndex((item) => item.id === postId);
    if (postIndex === -1) {
      callback({ success: false, error: '帖子不存在。' });
      return;
    }
    const post = posts[postIndex];
    if (socket.data.user.role !== '管理员' && socket.data.user.username !== post.author) {
      callback({ success: false, error: '没有权限删除该帖子。' });
      return;
    }
    posts.splice(postIndex, 1);
    io.emit('postsUpdated', posts);
    callback({ success: true });
  });

  socket.on('newPost', ({ title, content }, callback) => {
    if (!socket.data.user) {
      callback({ success: false, error: '请先登录再发布帖子。' });
      return;
    }
    if (!title || !content) {
      callback({ success: false, error: '帖子标题和内容不能为空。' });
      return;
    }
    const now = new Date().toLocaleString('zh-CN', { hour12: false });
    const nextId = posts.length ? Math.max(...posts.map((p) => p.id)) + 1 : 1;
    const newPost = {
      id: nextId,
      title,
      content,
      author: socket.data.user.username,
      role: socket.data.user.role,
      time: now,
      comments: []
    };
    posts.push(newPost);
    io.emit('postsUpdated', posts);
    callback({ success: true });
  });

  socket.on('newComment', ({ postId, text }, callback) => {
    if (!socket.data.user) {
      callback({ success: false, error: '请先登录后发表评论。' });
      return;
    }
    const post = posts.find((item) => item.id === postId);
    if (!post) {
      callback({ success: false, error: '帖子不存在。' });
      return;
    }
    if (!text) {
      callback({ success: false, error: '评论内容不能为空。' });
      return;
    }
    const now = new Date().toLocaleString('zh-CN', { hour12: false });
    post.comments.push({ author: socket.data.user.username, role: socket.data.user.role, text, time: now });
    io.emit('postsUpdated', posts);
    callback({ success: true });
  });

  socket.on('editAnnouncement', ({ id, title, content }, callback) => {
    if (!socket.data.user || socket.data.user.role !== '管理员') {
      callback({ success: false, error: '只有管理员可以修改公告。' });
      return;
    }
    const announcement = announcements.find((item) => item.id === id);
    if (!announcement) {
      callback({ success: false, error: '公告不存在。' });
      return;
    }
    if (!title || !content) {
      callback({ success: false, error: '公告标题和内容不能为空。' });
      return;
    }
    announcement.title = title;
    announcement.content = content;
    io.emit('announcementsUpdated', announcements);
    callback({ success: true });
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => {
  console.log(`Server is running on http://localhost:${port}`);
});
