import { Camera, Sprite, Scene, Entity, Button } from "../../JSGE/jsge.js";

const canvas = document.querySelector("#gameCanvas");

// Main camera: no background, so the child camera stays visible behind it
const cam = Camera.create({ canvas, position: { x: 0, y: 0 }, dimensions: { width: 1000, height: 600 }, backgroundColor: "#000" });

// Child camera: a 600x400 window, 200px from the left and 100px from the top
const childCam = Camera.create({ parent: cam, position: { x: 200, y: 100 }, dimensions: { width: 600, height: 400 }, backgroundColor: "#1d3557" });

let postProcess = true;

const squareSprite = Sprite.create({ dimensions: { width: 40, height: 40 } });
squareSprite.ctx.fillStyle = "#e63946";
squareSprite.ctx.fillRect(0, 0, 40, 40);
const square = Entity.create({ sprite: squareSprite, position: { x: 480, y: 280 } });
const toggleButton = Button.create({
  value: "Toggle Post Process",
  dimensions: { width: 200, height: 40 },
  position: { x: 10, y: 10 },
  onClick: () => { postProcess = !postProcess; },
});

const scene = Scene.create();
scene.add(square);
scene.add(toggleButton);

// onUpdate: called on every new frame, just before drawing
cam.onUpdate = () => {
  const mouse = cam.cameraMousePosition;
  if (mouse.x || mouse.y) {   // stays at (0, 0) until the mouse has moved
    square.position.x = mouse.x - 20;
    square.position.y = mouse.y - 20;
  }
};

// postProcess: draws directly on the camera, on top of everything
cam.postProcess = (camera) => {
  camera.cameraCtx.strokeStyle = "white";
  camera.cameraCtx.strokeRect(1, 1, camera.dimensions.width - 2, camera.dimensions.height - 2);
  if(postProcess) {
    // Check if square is inside or partially inside the child camera's view
    const squarePos = square.position;
    if (squarePos.x + 40 > childCam.position.x && squarePos.x < childCam.position.x + childCam.dimensions.width &&
        squarePos.y + 40 > childCam.position.y && squarePos.y < childCam.position.y + childCam.dimensions.height) {
        // Draw the hidded part of the square in yellow on the main camera
        camera.cameraCtx.fillStyle = "yellow";
        const hiddenX = Math.max(0, childCam.position.x - squarePos.x);
        const hiddenY = Math.max(0, childCam.position.y - squarePos.y);
        const hiddenWidth = Math.min(40, (squarePos.x + 40) - childCam.position.x);
        const hiddenHeight = Math.min(40, (squarePos.y + 40) - childCam.position.y);
        camera.cameraCtx.fillRect(squarePos.x + hiddenX, squarePos.y + hiddenY, hiddenWidth, hiddenHeight);
    }
  }
};

function mainLoop() {
  cam.clear();
  scene.draw(cam);
  cam.flipBuffer();
  requestAnimationFrame(mainLoop);
}
mainLoop();