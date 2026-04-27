// PM2 Ecosystem Config — used by: pm2 start ecosystem.config.js
module.exports = {
  apps: [{
    name:         'nikkahmatch',
    script:       'server.js',
    cwd:          '/var/www/nikkahmatch',
    instances:    1,           // increase to 'max' if you need multi-core (requires Redis for Socket.io)
    exec_mode:    'fork',
    watch:        false,
    max_memory_restart: '512M',
    env: {
      NODE_ENV: 'production',
      PORT:     3000
    },
    log_date_format: 'YYYY-MM-DD HH:mm:ss',
    error_file:  '/var/log/nikkahmatch-error.log',
    out_file:    '/var/log/nikkahmatch-out.log',
    merge_logs:  true,
    restart_delay: 3000,
    max_restarts:  10
  }]
};
