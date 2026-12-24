/**
 * Stand-ins for the services that alerts are sent to, so that tests do not
 * send real messages
 */

const http = require('http');
const net = require('net');

const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

/** Accept every email and keep it in "messages" */
async function startMailServer() {
  const messages = [];
  const server = net.createServer(socket => {
    let message = null;
    let buffer = '';
    socket.on('error', () => {});
    socket.write('220 test\r\n');
    socket.on('data', data => {
      buffer += data;
      const lines = buffer.split('\r\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (message?.reading) {
          if (line !== '.') {
            message.text += `${line}\n`;
            continue;
          }
          messages.push({ to: message.to, text: message.text });
          message = null;
        } else if (/^MAIL FROM/i.test(line)) {
          message = { to: [], text: '' };
        } else if (/^RCPT TO/i.test(line)) {
          message.to.push(/<(.*)>/.exec(line)[1]);
        } else if (/^DATA/i.test(line)) {
          message.reading = true;
          socket.write('354 go on\r\n');
          continue;
        }
        socket.write('250 ok\r\n');
      }
    });
  });
  const port = await listen(server);
  return { port, messages, stop: () => server.close() };
}

/** Accept Slack messages and keep them in "messages". Set "status" to refuse them. */
async function startSlackServer() {
  const slack = { messages: [], status: 200 };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', data => { body += data; });
    req.on('end', () => {
      if (slack.status === 200) slack.messages.push({ url: req.url, ...JSON.parse(body) });
      res.writeHead(slack.status).end();
    });
  });
  slack.origin = `http://127.0.0.1:${await listen(server)}`;
  slack.stop = () => server.close();
  return slack;
}

module.exports = { startMailServer, startSlackServer };
