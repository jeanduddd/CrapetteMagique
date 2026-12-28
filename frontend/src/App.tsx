import { useState, useEffect } from "react";
import { io } from "socket.io-client";
import MenuScreen from "./screens/menu/MenuScreen";
import WaitingScreen from "./screens/waiting/WaitingScreen";
import type { GameState, Location, PlayRequest } from "@shared/IPlayCard";
import FullRoomScreen from "./screens/full/FullRoomScreen";
import WonGameScreen from "./screens/won/WonGameScreen";
import LostGameScreen from "./screens/lost/LostGameScreen";
import DefaultWinGameScreen from "./screens/defaultWin/DefaultWinGameScreen";
import Game from "./screens/game/Game";
import { useWindowSize } from "./screenSize";

const SERVER_URL = import.meta.env.PROD ? undefined : "http://localhost:3001";

const socket = io(SERVER_URL, {
  autoConnect: false,
});

export default function App() {
  const [width, height] = useWindowSize();
  console.log(width, height);

  const [name, setName] = useState<string | null>(
    localStorage.getItem("pseudo"),
  );

  const [gameState, setGameState] = useState<GameState | null>(null);
  const [roomCode, setRoomCode] = useState<string | null>(
    localStorage.getItem("roomCode"),
  );

  const [view, setView] = useState<
    "MENU" | "WAITING" | "GAME" | "FULL" | "WON" | "LOST" | "DEFAULT"
  >(() => {
    return gameState ? "GAME" : "MENU";
  });

  const [playerId, setPlayerId] = useState<null | string>(
    localStorage.getItem("playerId"),
  );

  const connectToServer = (
    playerID: string | null,
    playerName: string,
    action: "joinRandom" | "createPrivate" | "joinPrivate",
    code?: string,
  ) => {
    localStorage.setItem("pseudo", playerName);
    localStorage.setItem("roomMode", action === "joinRandom" ? "random" : "private");
    if (action === "joinPrivate" && code) {
      localStorage.setItem("roomCode", code);
    } else {
      localStorage.removeItem("roomCode");
    }
    socket.auth = { sessionId: playerID, pseudo: playerName };
    socket.once("connect", () => {
      if (action === "joinPrivate") {
        socket.emit("joinPrivate", { code });
      } else {
        socket.emit(action);
      }
    });
    socket.connect();
  };

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorVisible, setErrorVisible] = useState<boolean>(false);
  const [errorKey, setErrorKey] = useState(0);

  const triggerError = (message: string) => {
    setErrorVisible(false);
    setErrorMessage(message);
    setErrorKey((prev) => prev + 1);
  };

  const [crapetteMagiqueVisible, setCrapetteMagiqueVisible] = useState(false);

  useEffect(() => {
    const playerId = localStorage.getItem("playerId");
    const name = localStorage.getItem("pseudo");

    if (playerId && !socket.connected) {
      socket.auth = { sessionId: playerId, pseudo: name };
      socket.once("connect", () => socket.emit("rejoin"));
      socket.connect();
    }

    socket.on("session", (donnees) => {
      localStorage.setItem("playerId", donnees.sessionId);
      setPlayerId(donnees.sessionId);

      socket.auth = {
        ...socket.auth,
        sessionId: donnees.sessionId,
        pseudo: localStorage.getItem("pseudo") ?? name,
      };
    });

    socket.on("wait", (data: { roomCode: string; isPrivate: boolean }) => {
      if (data.isPrivate) {
        localStorage.setItem("roomCode", data.roomCode);
      } else {
        localStorage.removeItem("roomCode");
      }
      localStorage.setItem("roomMode", data.isPrivate ? "private" : "random");
      setRoomCode(data.isPrivate ? data.roomCode : null);
      setView("WAITING");
    });

    socket.on("updateBoard", (receivedState: GameState) => {
      setGameState(receivedState);
      console.log("received correctly");

      setView("GAME");
    });

    socket.on("roomFull", () => {
      setView("FULL");
      socket?.disconnect();
      localStorage.removeItem("playerId");
      setPlayerId(null);
      localStorage.removeItem("roomCode");
      localStorage.removeItem("roomMode");
      setRoomCode(null);
    });

    socket.on("roomNotFound", () => {
      triggerError("Room not found.");
      socket.disconnect();
      localStorage.removeItem("roomCode");
      localStorage.removeItem("roomMode");
      localStorage.removeItem("playerId");
      setPlayerId(null);
      setRoomCode(null);
      setView("MENU");
    });

    socket.on("sessionExpired", () => {
      triggerError("Session expired.");
      socket?.disconnect();
      localStorage.removeItem("playerId");
      localStorage.removeItem("roomCode");
      localStorage.removeItem("roomMode");
      setPlayerId(null);
      setRoomCode(null);
      setView("MENU");
    });

    socket.on("moveError", (data) => {
      console.log(data.message);
      triggerError(data.message);
    });

    socket.on("won", () => {
      setView("WON");
      socket?.disconnect();
      localStorage.removeItem("playerId");
      localStorage.removeItem("roomCode");
      localStorage.removeItem("roomMode");
      setPlayerId(null);
      setRoomCode(null);
    });

    socket.on("lost", () => {
      setView("LOST");
      socket?.disconnect();
      localStorage.removeItem("playerId");
      localStorage.removeItem("roomCode");
      localStorage.removeItem("roomMode");
      setPlayerId(null);
      setRoomCode(null);
    });

    socket.on("wonByDefault", () => {
      setView("DEFAULT");
      socket?.disconnect();
      localStorage.removeItem("playerId");
      localStorage.removeItem("roomCode");
      localStorage.removeItem("roomMode");
      setPlayerId(null);
      setRoomCode(null);
    });

    socket.on("missedCrapette", () => {
      setCrapetteMagiqueVisible(true)
    });

    socket.on("didntMissedCrapette", () => {
      triggerError("No fault to call.");
    });

    return () => {
      socket.off("session");
      socket.off("wait");
      socket.off("updateBoard");
      socket.off("roomFull");
      socket.off("roomNotFound");
      socket.off("sessionExpired");
      socket.off("moveError");
      socket.off("won");
      socket.off("lost");
      socket.off("wonByDefault");
      socket.off("missedCrapette");
      socket.off("didntMissedCrapette");
    };
  }, []);

  const [origin, setOrigin] = useState<null | Location>(null);
  //const [destination, setDestination] = useState<null | Location>(null);

  const setOriginDrag = (origin: Location) => {
    console.log("origin: ", origin);
    setOrigin(origin);
  };

  const setDestinationDrop = (destination: Location) => {
    console.log("destination: ", destination);
    //setDestination(destination);
    if (origin !== null) {
      const playRequest: PlayRequest = {
        origin: origin,
        destination: destination,
      };
      socket?.emit("playCard", playRequest);
      console.log("I PLAYYY");
    }
  };

  const sayCrapette = () => {
    console.log("i said crapette");
    socket?.emit("crapette");
  };

  const revealDraw = () => {
    console.log("revealDraw");
    socket?.emit("revealDraw");
  };

  useEffect(() => {
    if (errorMessage === null) return;

    const timerShow = setTimeout(() => setErrorVisible(true), 10);
    const timerVisible = setTimeout(() => setErrorVisible(false), 1000);
    const timerMessage = setTimeout(() => setErrorMessage(null), 4000);

    return () => {
      clearTimeout(timerShow);
      clearTimeout(timerVisible);
      clearTimeout(timerMessage);
    };
  }, [errorKey, errorMessage]);

  useEffect(() => {
    if (crapetteMagiqueVisible === false) return;

    const timerVisible = setTimeout(
      () => setCrapetteMagiqueVisible(false),
      1000,
    );

    return () => {
      clearTimeout(timerVisible);
    };
  }, [crapetteMagiqueVisible]);

  const validateName = () => {
    if (name?.trim() === "" || name === null)
      return false;
    return true;
  };

  const handleRandomPlay = () => {
    if (!validateName() || name === null) {
      triggerError("Please enter your name.");
      return;
    }
    setView("WAITING");
    localStorage.removeItem("roomCode");
    setRoomCode(null);
    connectToServer(playerId, name, "joinRandom");
  };

  const handleCreatePrivate = () => {
    if (!validateName() || name === null) {
      triggerError("Please enter your name.");
      return;
    }
    setView("WAITING");
    localStorage.removeItem("roomCode");
    setRoomCode(null);
    connectToServer(playerId, name, "createPrivate");
  };

  const handleJoinPrivate = (code: string) => {
    if (!validateName() || name === null) {
      triggerError("Please enter your name.");
      return;
    }
    if (!code.trim()) {
      triggerError("Enter a room code.");
      return;
    }
    setView("WAITING");
    connectToServer(playerId, name, "joinPrivate", code.trim().toUpperCase());
  };

  const backToMenuAndDisconnect = () => {
    socket.emit("leaveRoom");
    socket.disconnect();
    localStorage.removeItem("playerId");
    localStorage.removeItem("roomCode");
    localStorage.removeItem("roomMode");
    setPlayerId(null);
    setRoomCode(null);
    setView("MENU");
  };

  const fontSize = Math.min(height, width) * 0.03;
  const paddingVert = Math.min(height, width) * 0.02;
  const paddingHor = Math.min(height, width) * 0.06;
  const crapetteFontSize = Math.min(height, width) * 0.15
  const crapetteImageSize = Math.min(height, width) / 1.5 ;

  return (
    <>
      {
        <p
          key={errorKey}
          style={{
            position: "absolute",
            top: "85%",
            left: "50%",
            transform: "translate( -50% , 0)",

            pointerEvents: "none",
            zIndex: 42,
            opacity: errorVisible === true ? 1 : 0,
            transition:
              errorVisible === false
                ? "opacity 3s ease-in-out"
                : "opacity 0.2s ease-out",
            textAlign: "center",
            color: "#FFFFFF",
            backgroundColor: "#7F1D1D",
            padding: `${paddingVert}px ${paddingHor}px`,
            borderRadius: "1.5em",
            boxShadow: "0 4px 6px rgba(0,0,0,0.5)",
            fontWeight: "bold",
            fontFamily: "sans-serif",
            fontSize: fontSize,
          }}
        >
          {errorMessage}
        </p>
      }
      <div
        style={{
          zIndex:50,
          position: "absolute",
          opacity: crapetteMagiqueVisible === true ? 1 : 0,
          transition: crapetteMagiqueVisible === false
                ? "opacity 2s ease-out"
                : "opacity 0s ease-out",
          width: "100vw",
          height: "100vh",
          pointerEvents: "none",
        }}
      >
        <p
          style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            width: "100vw",
            transform: "translate( -50% , -140%)",
            zIndex: 400,
            textAlign: "center",
            color: "#dfe533",
            fontSize: crapetteFontSize,
          }}
        >
          CRAPETTE !
        </p>
        <img
          style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            transform: "translate( -50% , -65%)",
            zIndex: 300,
          }}
          src="/baguetteMagique.png"
          height={crapetteImageSize}
        ></img>
      </div>
      {view === "MENU" && (
        <MenuScreen
          name={name ?? ""}
          handleNameChange={setName}
          handleRandomClick={handleRandomPlay}
          handleCreatePrivateClick={handleCreatePrivate}
          handleJoinPrivateClick={handleJoinPrivate}
        ></MenuScreen>
      )}
      {view === "WAITING" && (
        <WaitingScreen
          handleCancel={backToMenuAndDisconnect}
          roomCode={roomCode}
        ></WaitingScreen>
      )}
      {view === "FULL" && (
        <FullRoomScreen backToMenu={backToMenuAndDisconnect}></FullRoomScreen>
      )}
      {view === "WON" && (
        <WonGameScreen backToMenu={backToMenuAndDisconnect}></WonGameScreen>
      )}
      {view === "LOST" && (
        <LostGameScreen backToMenu={backToMenuAndDisconnect}></LostGameScreen>
      )}
      {view === "DEFAULT" && (
        <DefaultWinGameScreen
          backToMenu={backToMenuAndDisconnect}
        ></DefaultWinGameScreen>
      )}
      {view === "GAME" && (
        <Game
          revealDraw={revealDraw}
          origin={origin}
          setOrigin={setOriginDrag}
          setDestination={setDestinationDrop}
          gameState={gameState}
          sayCrapette={sayCrapette}
        ></Game>
      )}
    </>
  );
}
