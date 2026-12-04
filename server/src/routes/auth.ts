import { Router } from 'express';
import { get, checkPassword } from '../db';
import { signToken, authRequired, type AuthedRequest } from '../auth';

export const authRouter = Router();

function publicUser(u: any) {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    role: u.role,
    phone: u.phone,
    stationId: u.station_id ?? null,
    pickerId: u.picker_id ?? null,
  };
}

/** 统一登录：管理员/收青员用用户名，采茶工用工牌号（如 CG-0001，大小写均可） */
authRouter.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    res.status(400).json({ error: '请输入账号和密码' });
    return;
  }
  const uname = String(username).trim();
  const u = get<any>(
    `SELECT u.*, p.badge_no AS badge_no, p.name AS picker_name, p.garden_id AS p_garden, p.zone AS p_zone,
            s.name AS station_name
     FROM users u
     LEFT JOIN pickers p ON p.id = u.picker_id
     LEFT JOIN stations s ON s.id = u.station_id
     WHERE lower(u.username) = lower(?) AND u.active = 1`,
    [uname],
  );
  if (!u || !checkPassword(String(password), u.password_hash)) {
    res.status(401).json({ error: '账号或密码不正确' });
    return;
  }
  const token = signToken({
    uid: u.id,
    role: u.role,
    name: u.name,
    username: u.username,
    pickerId: u.picker_id ?? null,
    stationId: u.station_id ?? null,
  });
  res.json({
    token,
    user: {
      ...publicUser(u),
      badgeNo: u.badge_no ?? null,
      pickerName: u.picker_name ?? null,
      gardenId: u.p_garden ?? null,
      zone: u.p_zone ?? null,
      stationName: u.station_name ?? null,
    },
  });
});

authRouter.get('/me', authRequired, (req: AuthedRequest, res) => {
  const u = get<any>(
    `SELECT u.*, p.badge_no AS badge_no, p.name AS picker_name, p.garden_id AS p_garden, p.zone AS p_zone,
            g.name AS garden_name, s.name AS station_name
     FROM users u
     LEFT JOIN pickers p ON p.id = u.picker_id
     LEFT JOIN gardens g ON g.id = p.garden_id
     LEFT JOIN stations s ON s.id = u.station_id
     WHERE u.id=?`,
    [req.user!.uid],
  );
  if (!u) {
    res.status(404).json({ error: '用户不存在' });
    return;
  }
  res.json({
    user: {
      ...publicUser(u),
      badgeNo: u.badge_no ?? null,
      pickerName: u.picker_name ?? null,
      gardenId: u.p_garden ?? null,
      gardenName: u.garden_name ?? null,
      zone: u.p_zone ?? null,
      stationName: u.station_name ?? null,
    },
  });
});
