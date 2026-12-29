module.exports = {
    apps: [{
        name: "next",
        script: "/var/node/server.js",
        args: "",
        instances: "max",
        exec_mode: "cluster",
        env: {
            NODE_ENV: "production",
            HOSTNAME: "0.0.0.0"
        }
    }]
}
