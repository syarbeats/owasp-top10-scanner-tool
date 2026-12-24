const request = require('supertest');
const { startDatabase, stopDatabase, createProject } = require('./helpers');
const { User } = require('../models');
const app = require('../server');

beforeAll(startDatabase, 120000);
afterAll(stopDatabase);

test('a new password is stored hashed, and works for the next login', async () => {
  const { user, call } = await createProject();
  const { body } = await call('put', '/auth/profile', { password: 'new-password' }).expect(200);
  expect(body.password).toBeUndefined();

  expect((await User.findById(user.id)).password).toMatch(/^\$2/);
  const login = password => request(app).post('/api/auth/login').send({ email: user.email, password });
  await login('new-password').expect(200);
  await login('test-password').expect(400);
});

test('changing the name keeps the password', async () => {
  const { user, call } = await createProject();
  const { body } = await call('put', '/auth/profile', { username: 'renamed' }).expect(200);
  expect(body).toMatchObject({ id: user.id, username: 'renamed' });
  await request(app).post('/api/auth/login').send({ email: user.email, password: 'test-password' }).expect(200);
});
