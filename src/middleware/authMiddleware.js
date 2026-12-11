const jwt = require("jsonwebtoken");
const sessions = require("../services/sessions");

async function authMiddleware(req, res, next) {
  const authorization = req.headers.authorization;

  if (!authorization) {
    return res.status(401).json({
      success: false,
      message: "Token não informado."
    });
  }

  const [type, token] = authorization.split(" ");

  if (type !== "Bearer" || !token) {
    return res.status(401).json({
      success: false,
      message: "Token inválido."
    });
  }

  try {
    const session = await sessions.verifyToken(token);

    if (!session) {
      return res.status(401).json({
        success: false,
        message: "Sessão encerrada. Entre novamente.",
      });
    }

    req.userId = session.userId;
    req.sessionId = session.sid;

    return next();
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) return next(error);
    return res.status(401).json({
      success: false,
      message: "Token inválido ou expirado."
    });
  }
}


module.exports = authMiddleware;
